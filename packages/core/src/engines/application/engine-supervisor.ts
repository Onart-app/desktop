import { AppError } from '@onart/contracts';

import {
  DEFAULT_RESTART_POLICY,
  EXIT_REFUSED,
  EXIT_STDIN_CLOSED,
  decideAfterExit,
  nextEngineState,
} from '../domain/engine-lifecycle.ts';
import { isOwnEngineProcess } from '../domain/engine-identity.ts';
import { exitWithin } from '../../processes/index.ts';
import { claimEnginePort, reapEngineRecord, reapOwnEngine } from './engine-processes.ts';

import type { Clock } from '../../system/index.ts';
import type { LifecycleEvent, RestartPolicy } from '../domain/engine-lifecycle.ts';
import type { ProcessInfo, Sleep } from '../../processes/index.ts';
import type { EngineIdentity } from '../domain/engine-identity.ts';
import type {
  EngineProbe,
  EngineProcess,
  EngineProcessHandle,
  EngineRecord,
  EngineRecordStore,
} from './ports.ts';
import type { EngineKind, EngineState, EngineStatus } from '@onart/contracts';

/** How long the supervisor waits for each step. */
interface SupervisorTimings {
  /** From spawn to the first good `/system_stats` (ComfyUI on CPU took 9 s). */
  readonly readyTimeoutMs: number;
  readonly pollMs: number;
  /** After closing stdin, before the verified kill. */
  readonly stopTimeoutMs: number;
  /** After the kill, before giving up on the exit. */
  readonly killTimeoutMs: number;
}

/** How long the engine may take from its spawn to answering: the supervisor's default start limit. */
export const ENGINE_START_LIMIT_MS = 180_000;

const DEFAULT_TIMINGS: SupervisorTimings = {
  readyTimeoutMs: ENGINE_START_LIMIT_MS,
  pollMs: 500,
  stopTimeoutMs: 10_000,
  killTimeoutMs: 5000,
};

/** What `makeEngineSupervisor` needs. `onState` gets every state change (2.6: the EventBus). */
export interface EngineSupervisorDeps {
  readonly kind: EngineKind;
  readonly process: EngineProcess;
  readonly info: ProcessInfo;
  readonly probe: EngineProbe;
  readonly records: EngineRecordStore;
  readonly clock: Clock;
  readonly sleep: Sleep;
  readonly identity: EngineIdentity;
  /** The first port to try (config `ports.engine`, 9241 by default). */
  readonly firstPort: number;
  readonly onState: (status: EngineStatus) => void;
  /** The extra start flags the last spawn was given beside the studio's own: a failed start names them (`EngineFlagsFailedDetailsSchema`). */
  readonly startFlags?: () => readonly string[];
  readonly timings?: Partial<SupervisorTimings>;
  readonly restartPolicy?: RestartPolicy;
}

/** The engine process lifecycle: one engine at a time, started on demand. */
export interface EngineSupervisor {
  /** Starts the engine unless it is ready; concurrent callers share one start. */
  ensureRunning(): Promise<{ port: number }>;
  /** Closes stdin, waits, then kills our own verified processes if they are still alive. */
  stop(): Promise<void>;
  /** Stop, then start (after a sticky CUDA error). */
  restart(): Promise<{ port: number }>;
  status(): EngineStatus;
}

interface Running {
  readonly handle: EngineProcessHandle;
  readonly port: number;
  record: EngineRecord | undefined;
}

interface Context {
  readonly deps: EngineSupervisorDeps;
  readonly timings: SupervisorTimings;
  state: EngineState;
  message: string | undefined;
  running: Running | undefined;
  starting: Promise<{ port: number }> | undefined;
  stopping: Promise<void> | undefined;
  /** A caller wants the engine up: crashes restart it. `stop` clears it. */
  wanted: boolean;
  /** Bumped by `stop`: a start of an older generation gives up. */
  generation: number;
  restarts: number[];
}

const statusOf = (ctx: Context): EngineStatus => ({
  kind: ctx.deps.kind,
  state: ctx.state,
  model: null,
  ...(ctx.running === undefined
    ? {}
    : { pid: ctx.running.handle.launch.pid, port: ctx.running.port }),
  ...(ctx.message === undefined ? {} : { message: ctx.message }),
});

/** The state now (a plain read, so TypeScript does not narrow it across an `await`). */
const stateOf = (ctx: Context): EngineState => ctx.state;

const move = (ctx: Context, event: LifecycleEvent, message?: string): void => {
  ctx.state = nextEngineState(ctx.state, event);
  ctx.message = message;
  ctx.deps.onState(statusOf(ctx));
};

const unavailable = (message: string, details?: Record<string, unknown>): AppError =>
  new AppError('ENGINE_UNAVAILABLE', message, details === undefined ? {} : { details });

/** A start that failed; with extra flags it names them, since one of them may be why and only the user can change them. */
const failedStart = (
  ctx: Context,
  message: string,
  details?: Record<string, unknown>,
): AppError => {
  const flags = ctx.deps.startFlags?.() ?? [];
  return flags.length === 0
    ? unavailable(message, details)
    : unavailable(`${message} (started with the extra flags: ${flags.join(' ')})`, {
        ...details,
        reason: 'engine-flags',
        flags,
      });
};

/** The engine's exit code, wrapped, if it ends within `ms`; else `undefined`. */
const exitOf = async (
  ctx: Context,
  handle: EngineProcessHandle,
  ms: number,
): Promise<{ code: number | null } | undefined> =>
  exitWithin(
    handle.exited.then((code) => ({ code })),
    ms,
    ctx.deps.sleep,
  );

/** Records both PIDs with their facts in `data/run/engine.json`. */
const recordFacts = async (ctx: Context, run: Running): Promise<void> => {
  const { info, records, clock } = ctx.deps;
  const [launcher, interpreter] = await Promise.all([
    info.describe(run.handle.launcherPid),
    info.describe(run.handle.launch.pid),
  ]);
  if (launcher === undefined || interpreter === undefined) {
    return; // already gone: the exit watch reports it
  }
  run.record = { port: run.port, launcher, interpreter, recordedAt: clock.now().toISOString() };
  await records.write(run.record);
};

/** Kills what we started, verified: by the record, or by our own tree when there is none. */
const killStarted = async (ctx: Context, run: Running): Promise<void> => {
  const { info, identity, sleep } = ctx.deps;
  if (run.record !== undefined) {
    await info.terminate(run.record.interpreter);
    await info.terminate(run.record.launcher);
    return;
  }
  const launcher = await info.describe(run.handle.launcherPid);
  if (launcher !== undefined && isOwnEngineProcess(launcher, identity)) {
    await reapOwnEngine({ info, identity, sleep }, launcher);
  }
};

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Ends a started engine: stdin closed → exit 15 expected → else the verified kill. Never
 * throws: a failing kill, record clear or stdin close becomes part of the returned note, so
 * the caller always reaches its next state. The record is kept when the kill is uncertain (a
 * `terminate` rejected, or the process did not exit): the next start reaps it by its facts.
 */
const endProcess = async (ctx: Context, run: Running): Promise<string | undefined> => {
  const notes: string[] = [];
  try {
    run.handle.closeStdin();
  } catch (error) {
    notes.push(`closing the engine's stdin failed: ${errorText(error)}`);
  }
  let exit = await exitOf(ctx, run.handle, ctx.timings.stopTimeoutMs);
  let killFailed = false;
  if (exit === undefined) {
    try {
      await killStarted(ctx, run);
      notes.push('the engine ignored its closed stdin and was killed');
    } catch (error) {
      killFailed = true;
      notes.push(`the engine ignored its closed stdin and the kill failed: ${errorText(error)}`);
    }
    exit = await exitOf(ctx, run.handle, ctx.timings.killTimeoutMs);
  }
  if (ctx.running === run) {
    ctx.running = undefined;
  }
  if (exit === undefined || killFailed) {
    notes.push('the engine may still run; its record is kept for the next start');
    return notes.join('; ');
  }
  try {
    await ctx.deps.records.clear();
  } catch (error) {
    notes.push(`the engine record could not be cleared: ${errorText(error)}`);
  }
  if (notes.length === 0 && exit.code !== EXIT_STDIN_CLOSED && exit.code !== 0) {
    notes.push(`the engine exited with code ${String(exit.code)} on stop`);
  }
  return notes.length === 0 ? undefined : notes.join('; ');
};

const waitReady = async (ctx: Context, run: Running, generation: number): Promise<void> => {
  const { clock, probe, sleep } = ctx.deps;
  let exited: { code: number | null } | undefined;
  void run.handle.exited.then((code) => {
    exited = { code };
  });
  const deadline = clock.now().getTime() + ctx.timings.readyTimeoutMs;
  for (;;) {
    if (generation !== ctx.generation) {
      throw new AppError('CANCELLED', 'the engine start was cancelled by a stop');
    }
    if (exited !== undefined) {
      const said = run.handle.lastOutput?.();
      throw failedStart(
        ctx,
        `the engine exited with code ${String(exited.code)} while starting${said === undefined ? '' : `: ${said}`}`,
        { exitCode: exited.code },
      );
    }
    if (await probe.ready(run.port)) {
      return;
    }
    if (clock.now().getTime() >= deadline) {
      const seconds = String(Math.round(ctx.timings.readyTimeoutMs / 1000));
      throw failedStart(ctx, `the engine did not answer within ${seconds} s`);
    }
    await sleep(ctx.timings.pollMs);
  }
};

const launched = async (ctx: Context, port: number): Promise<Running> => {
  const result = await ctx.deps.process.start(port);
  if (result.kind === 'exited') {
    const refused = result.code === EXIT_REFUSED;
    throw failedStart(
      ctx,
      refused
        ? `the engine refused to start: ${result.reason}`
        : `the engine exited with code ${String(result.code)} before it started: ${result.reason}`,
      { exitCode: result.code, refused },
    );
  }
  const run: Running = { handle: result.handle, port, record: undefined };
  ctx.running = run;
  void result.handle.exited
    .then((code) => onExit(ctx, run, code))
    .catch((error: unknown) => {
      // The record could not be cleared or a restart failed: the state carries the reason.
      ctx.message = errorText(error);
    });
  await recordFacts(ctx, run);
  return run;
};

const startOnce = async (ctx: Context): Promise<{ port: number }> => {
  const generation = ctx.generation;
  const { info, identity, sleep, records, firstPort } = ctx.deps;
  move(ctx, 'start');
  try {
    await reapEngineRecord({ info, identity, sleep }, records);
    const port = await claimEnginePort({ info, identity, sleep }, firstPort);
    const run = await launched(ctx, port);
    await waitReady(ctx, run, generation);
    move(ctx, 'ready');
    return { port };
  } catch (error) {
    if (ctx.state === 'starting') {
      const note = ctx.running === undefined ? undefined : await endProcess(ctx, ctx.running);
      const reason = errorText(error);
      move(ctx, 'crashed', note === undefined ? reason : `${reason} (${note})`);
    }
    throw error;
  }
};

const ensureEngine = async (ctx: Context): Promise<{ port: number }> => {
  ctx.wanted = true;
  if (ctx.state === 'ready' && ctx.running !== undefined) {
    return { port: ctx.running.port };
  }
  if (ctx.stopping !== undefined) {
    await ctx.stopping;
  }
  ctx.starting ??= startOnce(ctx).finally(() => {
    ctx.starting = undefined;
  });
  return ctx.starting;
};

/** A crash after `ready`: report it, then restart within the policy (exit 2: never). */
const onExit = async (ctx: Context, run: Running, code: number | null): Promise<void> => {
  if (ctx.running !== run || ctx.state !== 'ready') {
    return; // a start or a stop owns this exit
  }
  ctx.running = undefined;
  let clearNote = '';
  try {
    await ctx.deps.records.clear();
  } catch (error) {
    clearNote = ` (its record could not be cleared: ${errorText(error)})`;
  }
  if (stateOf(ctx) !== 'ready') {
    return; // a stop began while the record was cleared: it owns the state now
  }
  const now = ctx.deps.clock.now().getTime();
  const policy = ctx.deps.restartPolicy ?? DEFAULT_RESTART_POLICY;
  const decision = decideAfterExit(code, ctx.restarts, now, policy);
  const exitLine = `the engine exited with code ${String(code)}${clearNote}`;
  if (decision.action === 'refused') {
    move(ctx, 'crashed', `${exitLine}: refused, not restarting`);
    return;
  }
  if (decision.action === 'give-up') {
    move(ctx, 'crashed', `${exitLine}; ${String(decision.restarts)} restarts already, giving up`);
    return;
  }
  move(ctx, 'crashed', `${exitLine}; restarting`);
  ctx.restarts = [...ctx.restarts.filter((at) => now - at < policy.windowMs), now];
  await ctx.deps.sleep(decision.delayMs);
  // A stop or another start may have run during the back-off: restart only from `failed`.
  if (ctx.wanted && stateOf(ctx) === 'failed' && ctx.starting === undefined) {
    await ensureEngine(ctx).catch(() => undefined); // the failed state carries the reason
  }
};

const stopEngine = async (ctx: Context): Promise<void> => {
  ctx.wanted = false;
  ctx.generation += 1;
  if (ctx.state === 'stopped') {
    return;
  }
  move(ctx, 'stop');
  await ctx.starting?.catch(() => undefined);
  // `endProcess` never throws, so a stop always ends in `stopped`, from where a start is allowed.
  const note = ctx.running === undefined ? undefined : await endProcess(ctx, ctx.running);
  move(ctx, 'exited', note);
};

/**
 * Builds the engine supervisor: picks the port (a stale engine
 * of ours is ended, a foreign owner is skipped), starts the launcher, records both PIDs with
 * their facts, polls the probe until ready, restarts after a crash within the policy (exit
 * 2 is a refusal: never), and stops by closing stdin. Every state change goes to `onState`.
 */
export const makeEngineSupervisor = (deps: EngineSupervisorDeps): EngineSupervisor => {
  const ctx: Context = {
    deps,
    timings: { ...DEFAULT_TIMINGS, ...deps.timings },
    state: 'stopped',
    message: undefined,
    running: undefined,
    starting: undefined,
    stopping: undefined,
    wanted: false,
    generation: 0,
    restarts: [],
  };
  const stop = (): Promise<void> => {
    ctx.stopping ??= stopEngine(ctx).finally(() => {
      ctx.stopping = undefined;
    });
    return ctx.stopping;
  };
  return {
    ensureRunning: () => ensureEngine(ctx),
    stop,
    restart: async () => {
      await stop();
      return ensureEngine(ctx);
    },
    status: () => statusOf(ctx),
  };
};
