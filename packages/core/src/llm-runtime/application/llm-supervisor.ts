import { AppError } from '@onart/contracts';

import { buildLlamaArgs } from '../domain/args.ts';
import {
  HEALTH_POLL_MS,
  nextServerState,
  readyTimeoutMs,
  recordCrash,
} from '../domain/llm-server-lifecycle.ts';
import { classifyStartFailure } from '../domain/start-failure.ts';
import {
  endByFacts,
  endsWithin,
  killRun,
  makeSerialLane,
  quietly,
  reapRecordedProcess,
  unattached,
} from '../../processes/index.ts';
import { writeReadyRecord } from './llm-ready-record.ts';
import { targetKey } from './llm-target.ts';

import type { Clock } from '../../system/index.ts';
import type { Killable, PortProbe, ProcessInfo, SerialLane, Sleep } from '../../processes/index.ts';
import type { LlmServerEvent, LlmServerState } from '../domain/llm-server-lifecycle.ts';
import type { LlmTarget } from './llm-target.ts';
import type {
  LlmLauncher,
  LlmLoadCache,
  LlmLogReader,
  LlmProbe,
  LlmProcessHandle,
  LlmRecord,
  LlmRecordStore,
} from './ports.ts';
import type { Device, FitTier, LlmStartFailure } from '@onart/contracts';

/** The server's state as the supervisor knows it; the runtime adds `waiting`, `no-model` and `no-engine`. */
export interface LlmSupervisorStatus {
  readonly state: Extract<LlmServerState, 'stopped' | 'starting' | 'ready' | 'stopping' | 'failed'>;
  /** The installed id the process runs or is starting. */
  readonly model?: string;
  readonly device?: Device;
  readonly port?: number;
  readonly reason?: LlmStartFailure;
  /** UTC ISO-8601 when the state began. */
  readonly since: string;
}

/** What `makeLlmSupervisor` needs. */
export interface LlmSupervisorDeps {
  readonly launcher: LlmLauncher;
  readonly probe: LlmProbe;
  readonly records: LlmRecordStore;
  readonly logs: LlmLogReader;
  readonly info: ProcessInfo;
  /** Whether something accepts connections on a port of the range: a TCP look, no process table. */
  readonly portProbe: PortProbe;
  readonly clock: Clock;
  readonly sleep: Sleep;
  /** Absolute path of `llama-server.exe` (a fake in tests), read at each start. */
  readonly exe: () => string;
  /** Absolute path of `data/logs/llm.log`. */
  readonly logFile: string;
  /** The studio's empty folder for `--slot-save-path` (`data/run/llm-slots`), so the slot can be erased; absent in tests. */
  readonly slotDir?: string | undefined;
  /**
   * The user's extra start flags (`llm.flags`), read at every spawn: the words the installed llama-server takes, in order. The wiring
   * keeps what each spawn was given, so it can tell whether the running server is on other flags.
   */
  readonly extraArgs?: (() => Promise<readonly string[]>) | undefined;
  /** The ports it may take, in order (9250–9254; tests pass their own). */
  readonly ports: readonly number[];
  /** The state changed (or the port, model, reason did): the runtime publishes `llm.server`. */
  readonly onChange: () => void;
  /** Hears a failure that is no state of ours, such as a record that could not be cleared. */
  readonly onError?: (error: unknown) => void;
  /** The free VRAM now, MB, or `undefined` without a reading: read before the spawn and at `ready` (`deltaMb`). A reading that throws is no reading. */
  readonly freeMb?: () => Promise<number | undefined>;
  /** Where a start that reaches `ready` keeps its load time and VRAM per model file. */
  readonly loads: LlmLoadCache;
}

/** The studio's one llama-server process: starts it, watches it, ends it, and remembers what it failed at. */
export interface LlmSupervisor {
  status(): LlmSupervisorStatus;
  /**
   * The free VRAM (MB) read just before the spawn of the start under way, while the state is `starting` on the GPU;
   * `undefined` otherwise. The memory reads the helper's growing VRAM from it (free before less free now).
   */
  startFreeMb(): number | undefined;
  /**
   * Makes the server run `target`, starting it, or restarting it when it runs something else or `options.restart` says
   * so, and resolves with its port once `/health` answers 200. The caller holds the GPU lane. A concurrent call waits its
   * turn. A `failed` state that belongs to this same target is not retried here.
   * @throws {AppError} `LLM_UNAVAILABLE` with `details.reason` `failed` (and `details.failure`) when the start failed or
   * the last one is still failed for this target; `CANCELLED` when `signal` aborts (the half-started child is ended).
   */
  ensure(
    target: LlmTarget,
    signal?: AbortSignal,
    options?: { readonly restart?: boolean },
  ): Promise<number>;
  /** A call to the server got a 5xx or lost its connection: that is a crash. Ends what is left of the process. */
  noteCallFailure(): Promise<void>;
  /**
   * Ends the process (verified), clears the record and leaves `stopped`, through `stopping` while the kill runs (plan
   * 3.88). A sticky failure stays.
   */
  stop(): Promise<void>;
  /** Forgets a sticky failure (a user's change, `llm.restart`): the state becomes `stopped`. */
  clearFailure(): void;
  /** True when the server is `failed` for exactly this target. */
  failedFor(target: LlmTarget): boolean;
  /**
   * At boot: ends a process the record names (a crashed studio left it) and the one the retired `llm-start.cmd` left,
   * both only after their facts check out; nothing else is ever touched. A recorded process that cannot be ended keeps
   * its record and the supervisor starts `stuck`: the first `ensure` retries the kill and fails `other` if it still lives.
   */
  reap(): Promise<void>;
}

/** A process we started. */
interface Run extends Killable<LlmProcessHandle> {
  readonly target: LlmTarget;
  readonly key: string;
  readonly port: number;
  readonly handle: LlmProcessHandle;
  readonly logOffset: number;
  /** Which placement the arguments asked for: `-ngl all` is the one an out-of-memory teaches us to drop. */
  readonly fit: FitTier;
}

/** Everything the supervisor's functions share. */
interface Context {
  readonly deps: LlmSupervisorDeps;
  state: LlmSupervisorStatus['state'];
  since: string;
  run: Run | undefined;
  reason: LlmStartFailure | undefined;
  /** The target the sticky failure belongs to. */
  failedKey: string | undefined;
  crashes: readonly number[];
  /** The free VRAM before the current start's spawn, MB; `undefined` without a reading or for a CPU start. */
  freeBefore: number | undefined;
  /** Models whose `-ngl all` ran out of memory: they start with `--fit on` from then on. */
  readonly refit: Set<string>;
  /** A process a kill could not end (also at boot): its record is kept, so no other server starts until it is gone (or the next boot reaps it). */
  stuck: Killable<LlmProcessHandle> | undefined;
  /** One state change at a time. */
  readonly lane: SerialLane;
}

/** The part of the log read for failure words. */
const LOG_TAIL_BYTES = 64 * 1024;
/** How long the process gets to end after the verified kill. */
const KILL_WAIT_MS = 5000;

const startFailed = (reason: LlmStartFailure): AppError =>
  new AppError('LLM_UNAVAILABLE', `The helper's llama-server did not start (${reason})`, {
    details: { reason: 'failed', failure: reason },
  });

const cancelled = (): AppError => new AppError('CANCELLED', 'The model start was cancelled');

const move = (ctx: Context, event: LlmServerEvent): void => {
  const next = nextServerState(ctx.state, event);
  if (next !== ctx.state) {
    // this supervisor's events never lead to `waiting`, `no-model` or `no-engine`: those are the runtime's
    ctx.state = next as Context['state'];
    ctx.since = ctx.deps.clock.now().toISOString();
  }
  ctx.deps.onChange();
};

const statusOf = (ctx: Context): LlmSupervisorStatus => ({
  state: ctx.state,
  ...(ctx.run === undefined
    ? {}
    : { model: ctx.run.target.id, device: ctx.run.target.device, port: ctx.run.port }),
  ...(ctx.state === 'failed' && ctx.reason !== undefined ? { reason: ctx.reason } : {}),
  since: ctx.since,
});

const logOf = (ctx: Context, run: Run): Promise<string> =>
  ctx.deps.logs.tail(ctx.deps.logFile, run.logOffset, LOG_TAIL_BYTES).catch(() => '');

/**
 * Ends the process we started by a verified kill (`terminate` re-checks its facts) and waits a little for it to go. It is
 * gone when `terminate` answered (`terminated`, `gone`, or `mismatch`: the PID is someone else's now) or it exited; the
 * record is cleared only then, see `killRun`.
 */
const kill = (ctx: Context, run: Killable<LlmProcessHandle>): Promise<boolean> =>
  killRun(ctx, ctx.deps, run, async () => {
    const answered = await endByFacts(ctx.deps, run.facts);
    if (run.handle !== undefined) {
      await endsWithin(run.handle, KILL_WAIT_MS, ctx.deps.sleep);
    }
    return answered || run.exited;
  });

/** An out-of-memory on `-ngl all` teaches us to start that model with `--fit on`. */
const learnFrom = (ctx: Context, run: Run, words: LlmStartFailure | undefined): void => {
  if (
    words === 'out-of-memory' &&
    run.fit === 'full' &&
    run.target.device === 'gpu' &&
    run.target.layers === undefined
  ) {
    ctx.refit.add(run.target.id);
  }
};

/** A start that did not work: the process is gone, the state is `failed` and sticky for this target. */
const failStart = async (
  ctx: Context,
  run: Run,
  why: LlmStartFailure | undefined,
): Promise<never> => {
  const words = classifyStartFailure(await logOf(ctx, run));
  learnFrom(ctx, run, words);
  await kill(ctx, run);
  ctx.run = undefined;
  ctx.reason = words ?? why ?? 'other';
  ctx.failedKey = run.key;
  move(ctx, 'fail');
  throw startFailed(ctx.reason);
};

/** A start cancelled by its caller: the half-started child is ended and nothing failed. */
const cancelStart = async (ctx: Context, run: Run): Promise<never> => {
  await kill(ctx, run);
  ctx.run = undefined;
  move(ctx, 'stop');
  throw cancelled();
};

/**
 * The process ended without being asked (or a call proved it dead): a crash is counted, the record cleared, the state
 * `stopped` and nothing starts it again (a crash is no load), or, at the third crash in ten minutes, `failed`
 * (`crashed`).
 * `end` first ends a process that is still alive; when that kill fails the record stays (the process still holds VRAM,
 * the next boot reaps it) and `start` refuses to run beside it.
 */
const crashed = async (ctx: Context, run: Run, end: boolean): Promise<void> => {
  run.planned = true;
  const gone = end ? await kill(ctx, run) : true;
  learnFrom(ctx, run, classifyStartFailure(await logOf(ctx, run)));
  if (ctx.run !== run) {
    return; // a restart or a stop took over while the log was read
  }
  ctx.run = undefined;
  if (gone) {
    await quietly(ctx.deps.onError, () => ctx.deps.records.clear());
  }
  const counted = recordCrash(ctx.crashes, ctx.deps.clock.now().getTime());
  ctx.crashes = counted.crashes;
  move(ctx, 'exit');
  if (counted.tooMany) {
    ctx.reason = 'crashed';
    ctx.failedKey = run.key;
    move(ctx, 'fail');
  }
};

const watchExit = (ctx: Context, run: Run): void => {
  void run.handle.exited().then(() => {
    run.exited = true;
    if (!run.planned && ctx.run === run && ctx.state === 'ready') {
      void ctx.lane.run(() => crashed(ctx, run, false));
    }
  });
};

/**
 * The first free port of the range: a port that anything listens on is foreign and is skipped, never ended. A TCP look at
 * `127.0.0.1`, not a process-table query: a listener on another address only would not be seen, and the spawn would then fail.
 */
const freePort = async (ctx: Context): Promise<number | undefined> => {
  for (const port of ctx.deps.ports) {
    if (!(await ctx.deps.portProbe.listening(port))) {
      return port;
    }
  }
  return undefined;
};

const spawn = async (ctx: Context, target: LlmTarget, key: string, port: number): Promise<Run> => {
  const fit = ctx.refit.has(target.id) && target.fit === 'full' ? 'partial' : target.fit;
  const args = buildLlamaArgs({
    model: target.modelPath,
    projector: target.projectorPath,
    port,
    context: target.context,
    device: target.device,
    fit,
    layers: target.layers,
    slotDir: ctx.deps.slotDir,
    extra: await ctx.deps.extraArgs?.(),
  });
  const { deps } = ctx;
  const started = await deps.launcher.start({
    exe: deps.exe(),
    args,
    logFile: deps.logFile,
    ...(deps.slotDir === undefined ? {} : { slotDir: deps.slotDir }),
  });
  const run: Run = {
    target,
    key,
    port,
    handle: started.handle,
    facts: started.facts,
    logOffset: started.logOffset,
    fit,
    exited: false,
    planned: false,
  };
  watchExit(ctx, run);
  return run;
};

/** Waits for `/health` 200. */
const waitReady = async (
  ctx: Context,
  run: Run,
  signal: AbortSignal | undefined,
): Promise<void> => {
  const { deps } = ctx;
  const deadline = deps.clock.now().getTime() + readyTimeoutMs(run.target.loadBytes);
  for (;;) {
    if (signal?.aborted === true) {
      return cancelStart(ctx, run);
    }
    if (run.exited) {
      return failStart(ctx, run, undefined);
    }
    if ((await deps.probe.health(run.port, signal)) === 'ready') {
      return;
    }
    if (deps.clock.now().getTime() >= deadline) {
      return failStart(ctx, run, 'timeout');
    }
    await deps.sleep(HEALTH_POLL_MS);
  }
};

/** A failure before any process exists (no free port, the spawn itself failed): sticky for this target. */
const failEarly = (ctx: Context, key: string, reason: LlmStartFailure): never => {
  ctx.reason = reason;
  ctx.failedKey = key;
  move(ctx, 'fail');
  throw startFailed(reason);
};

const start = async (
  ctx: Context,
  target: LlmTarget,
  key: string,
  signal: AbortSignal | undefined,
): Promise<number> => {
  if (signal?.aborted === true) {
    throw cancelled();
  }
  ctx.freeBefore = undefined;
  move(ctx, 'spawn');
  if (ctx.stuck !== undefined && !(await kill(ctx, ctx.stuck))) {
    return failEarly(ctx, key, 'other'); // the record still names a live server: a second one would orphan it
  }
  const port = await freePort(ctx);
  if (port === undefined) {
    return failEarly(ctx, key, 'ports-busy');
  }
  const freeBefore = await ctx.deps.freeMb?.().catch(() => undefined);
  ctx.freeBefore = target.device === 'gpu' ? freeBefore : undefined;
  let run: Run;
  try {
    run = await spawn(ctx, target, key, port);
  } catch (error) {
    ctx.deps.onError?.(error);
    return failEarly(ctx, key, 'other');
  }
  ctx.run = run;
  const startedAt = ctx.deps.clock.now();
  const record: LlmRecord = {
    pid: run.facts.pid,
    facts: run.facts,
    port,
    model: target.id,
    startedAt: startedAt.toISOString(),
    logOffset: run.logOffset,
  };
  await quietly(ctx.deps.onError, () => ctx.deps.records.write(record));
  ctx.deps.onChange();
  await waitReady(ctx, run, signal);
  await writeReadyRecord(ctx.deps, { target, startedAt, freeBefore });
  if (run.exited) {
    // it died between its health answer and here: `watchExit` ignores a start in progress, so the failure is ours to report
    return failStart(ctx, run, undefined);
  }
  move(ctx, 'ready');
  return port;
};

const stopRun = async (ctx: Context): Promise<void> => {
  const ending = ctx.run;
  if (ending === undefined) {
    return;
  }
  move(ctx, 'halt');
  await kill(ctx, ending);
  if (ctx.run === ending) {
    ctx.run = undefined;
  }
  move(ctx, 'stop');
};

const clearFailure = (ctx: Context): void => {
  if (ctx.state === 'failed') {
    ctx.reason = undefined;
    ctx.failedKey = undefined;
    ctx.crashes = [];
    move(ctx, 'reset');
  }
};

const ensure = (
  ctx: Context,
  target: LlmTarget,
  signal: AbortSignal | undefined,
  restart: boolean,
): Promise<number> =>
  ctx.lane.run(async () => {
    const key = targetKey(target);
    if (ctx.state === 'failed') {
      if (ctx.failedKey === key && !restart) {
        throw startFailed(ctx.reason ?? 'other');
      }
      clearFailure(ctx);
    }
    if (ctx.run !== undefined && !ctx.run.exited && ctx.run.key === key && !restart) {
      return ctx.run.port;
    }
    await stopRun(ctx);
    return start(ctx, target, key, signal);
  });

/** A wedged process is no use to the next call, and a restart is cheap. */
const noteCallFailure = (ctx: Context): Promise<void> =>
  ctx.lane.run(async () => {
    const failing = ctx.run;
    if (failing !== undefined && !failing.planned && ctx.state === 'ready') {
      await crashed(ctx, failing, true);
    }
  });

/**
 * Builds the supervisor of the studio's llama-server. One process at a time, ours only by
 * the record in `llm.json`; started lazily by whoever holds the GPU lane; ended by a verified kill, never by name.
 */
export const makeLlmSupervisor = (deps: LlmSupervisorDeps): LlmSupervisor => {
  const ctx: Context = {
    deps,
    state: 'stopped',
    since: deps.clock.now().toISOString(),
    run: undefined,
    reason: undefined,
    failedKey: undefined,
    crashes: [],
    freeBefore: undefined,
    refit: new Set(),
    stuck: undefined,
    lane: makeSerialLane(),
  };
  return {
    status: () => statusOf(ctx),
    startFreeMb: () => (ctx.state === 'starting' ? ctx.freeBefore : undefined),
    ensure: (target, signal, options) => ensure(ctx, target, signal, options?.restart === true),
    noteCallFailure: () => noteCallFailure(ctx),
    stop: () => ctx.lane.run(() => stopRun(ctx)),
    clearFailure: () => {
      clearFailure(ctx);
    },
    failedFor: (target) => ctx.state === 'failed' && ctx.failedKey === targetKey(target),
    reap: () =>
      ctx.lane.run(async () => {
        // at boot: ends the process this data dir's record names (a crashed studio left it); any other listener on the port range is foreign and never touched
        const left = await reapRecordedProcess({
          records: deps.records,
          info: deps.info,
          onError: deps.onError,
        });
        if (left !== undefined) {
          // the orphan still lives and its record stays: `start` retries the kill and refuses to run beside it
          ctx.stuck = unattached(left);
          deps.launcher.keepLog?.(deps.logFile, left.pid); // it goes on writing to llm.log, which then has no spawn to watch it
        }
      }),
  };
};
