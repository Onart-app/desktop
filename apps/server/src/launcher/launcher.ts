import { AppError, isSameProcess, PRODUCT_NAME } from '@onart/contracts';

import { SERVER_EXIT_CODES } from '../server-exit.ts';

import { reap } from './reap.ts';

import type { ReapResult } from './reap.ts';
import type {
  Browser,
  Probe,
  RecordStore,
  ServerSpawner,
  StartLock,
  StudioProbe,
  StudioRecord,
} from './ports.ts';
import type {
  Clock,
  EngineRecordStore,
  LlmRecordStore,
  McpRecordStore,
  PortOwner,
  ProcessFacts,
  ProcessInfo,
} from '@onart/core';
import type { Health, LaunchFailureDetails, ShutdownReason } from '@onart/contracts';

/** How long `up` waits for `/health` after the start (under 60 s). */
const START_TIMEOUT_MS = 60_000;
/**
 * How long `down` waits for a graceful exit before it kills the recorded PID. The server's
 * worst-case shutdown, with a hung engine and PowerShell calls of ~3 s each: listener 2 s +
 * scheduler abort 5 s + socket close 3 s + stdin wait 10 s + two verified kills 6 s + exit wait
 * 5 s + job settle 2 s + LoRA settle 2 s = 35 s, then the database and logs close. A running
 * engine install and the model downloads abort in parallel with the scheduler's 5 s (`wire.ts`
 * `makeStopWork`; a download stops within ~2 s and keeps its `.part`), so they add nothing. 45 s
 * leaves ~10 s of margin; change a bound in `wire.ts`, `create-app.ts` or the supervisor, change this. The 3 + 10 + 6 + 5 s of
 * the engines' stop is also a hard cap (`PROCESS_STOP_MS`, `stop-budget.ts`): a PowerShell call that hangs to its own
 * timeout is cut off there, so it cannot take the studio past the grace.
 */
const STOP_GRACE_MS = 45_000;
/** How long a killed process may take to vanish. */
const KILL_WAIT_MS = 5000;
const POLL_MS = 250;

/** What the launcher works with; `main.ts` wires the Windows implementations. */
export interface LauncherDeps {
  readonly port: number;
  /**
   * The key of this launcher's data folder (`dataKeyOf`): an Onart that answers `/health` with another key is another copy of
   * Onart, and is never joined.
   */
  readonly dataKey: string;
  /** Windows process facts and the verified kill (infra's `makeWindowsProcessInfo`). */
  readonly processes: ProcessInfo;
  /** True while a process with this PID exists (cheap; no PowerShell). */
  readonly isAlive: (pid: number) => boolean;
  readonly spawner: ServerSpawner;
  readonly probe: StudioProbe;
  readonly records: RecordStore;
  /** The exclusive start lock: only its holder may spawn a server. */
  readonly lock: StartLock;
  readonly browser: Browser;
  /**
   * `data/run/llm.json`, the llama-server this data dir started: a forced stop of the studio ends it too,
   * after its facts are checked again, because Windows does not end a child with its parent. Absent: nothing to end.
   */
  readonly llm?: Pick<LlmRecordStore, 'read' | 'clear'>;
  /** `data/run/engine.json` and `data/run/mcp.json`: what `reap` ends besides the studio and the llama-server. */
  readonly engine?: Pick<EngineRecordStore, 'read' | 'clear'>;
  readonly mcp?: Pick<McpRecordStore, 'read' | 'clear'>;
  readonly clock: Clock;
  readonly sleep: (ms: number) => Promise<void>;
}

/** The studio as `studio status` reports it. */
interface StudioStatus {
  readonly state: 'running' | 'stopped';
  readonly url: string;
  readonly port: number;
  readonly pid: number | null;
  readonly startedAt: string | null;
  readonly uptimeMs: number | null;
  /** True when the running server is the one the PID file records (this launcher started it). */
  readonly managed: boolean;
}

/** What `studio up` did. */
interface UpResult extends StudioStatus {
  readonly action: 'started' | 'already-running';
  readonly opened: boolean;
}

/** What `studio down` did. */
interface DownResult {
  readonly state: 'stopped';
  readonly action: 'stopped' | 'killed' | 'not-running';
  readonly pid: number | null;
}

/** The launcher's three commands. */
export interface Launcher {
  up(options: { open: boolean }): Promise<UpResult>;
  /**
   * Stops the studio. While an anonymous session that holds a frame lives the studio refuses and so does `down`, killing
   * nothing, unless `force` (the user's own quit): a stop purges the session. A session with no frame is ended by the stop.
   * @throws {AppError} `CONFLICT` (`details.reason: 'anonymous'`) in that case.
   */
  down(options?: {
    readonly force?: boolean;
    /** Why, when another copy of Onart asks the studio to make way: the studio then refuses while it works. */
    readonly reason?: ShutdownReason;
  }): Promise<DownResult>;
  status(): Promise<StudioStatus>;
  /**
   * Ends what of the studio's own still runs by its records (the studio, ComfyUI, the llama-server, the MCP server), each only
   * while it is the recorded process: what a stop that failed leaves behind.
   */
  reap(): Promise<ReapResult>;
}

/** The deps plus the studio URL, shared by the steps below. */
interface Ctx extends LauncherDeps {
  readonly url: string;
}

/**
 * The `details` of a failed `up`: the reason first (the shell picks its error window by it,
 * contracts `LaunchFailureDetails`), then what is known.
 */
const failure = (
  reason: LaunchFailureDetails['reason'],
  rest: Omit<LaunchFailureDetails, 'reason'> = {},
): LaunchFailureDetails => ({ reason, ...rest });

/** True when `facts` describe the very process `record` names (contracts' `isSameProcess`: PID, exe and start time). */
export const isRecordedProcess = (record: StudioRecord, facts: ProcessFacts | undefined): boolean =>
  facts !== undefined && isSameProcess(facts, record);

const describeHolder = (holder: PortOwner): string =>
  `${holder.facts?.exePath ?? 'a protected process'} (PID ${String(holder.pid)})`;

/** Polls `done` every 250 ms until it holds or `deadlineMs` passes on the clock. */
const until = async (
  ctx: Ctx,
  deadlineMs: number,
  done: () => Promise<boolean>,
): Promise<boolean> => {
  const end = ctx.clock.now().getTime() + deadlineMs;
  for (;;) {
    if (await done()) return true;
    if (ctx.clock.now().getTime() >= end) return false;
    await ctx.sleep(POLL_MS);
  }
};

const running = (ctx: Ctx, pid: number, record: StudioRecord | undefined): StudioStatus => {
  const managed = record?.pid === pid && record.port === ctx.port;
  const startedAt = managed ? record.startedAt : null;
  return {
    state: 'running',
    url: ctx.url,
    port: ctx.port,
    pid,
    startedAt,
    uptimeMs: startedAt === null ? null : ctx.clock.now().getTime() - Date.parse(startedAt),
    managed,
  };
};

const foreignAnswer = (ctx: Ctx, status: number): AppError =>
  new AppError(
    'CONFLICT',
    `${ctx.url} answers, but not as ${PRODUCT_NAME} (HTTP ${String(status)}): another program holds port ${String(ctx.port)}. Close it or set ports.server in data/config.json`,
    { details: failure('port-answers', { port: ctx.port, status }) },
  );

/** The refusal for an Onart that answers on the port but serves another data folder: another copy, left as it is. */
const otherCopy = (ctx: Ctx, health: Health): AppError =>
  new AppError(
    'CONFLICT',
    `Another copy of ${PRODUCT_NAME} (PID ${String(health.pid)}) serves a different data folder on port ${String(ctx.port)}; stop it first`,
    { details: failure('other-copy', { port: ctx.port, pid: health.pid }) },
  );

/**
 * The Onart that answered, when it is this launcher's own studio (or an older one that reports no key); otherwise it serves
 * another data folder: another copy of Onart, which is left as it is.
 * @throws {AppError} `CONFLICT` (`details.reason: 'other-copy'`).
 */
const ownStudio = (ctx: Ctx, health: Health): Health => {
  if (health.dataKey === undefined || health.dataKey === ctx.dataKey) {
    return health;
  }
  throw otherCopy(ctx, health);
};

/**
 * Whether `down` may stop the Onart that answered: it reports this folder's key, or it reports none (an older studio) and is the
 * very process this folder's record names. Anything else is another copy.
 */
const isOwnForDown = (ctx: Ctx, health: Health, record: StudioRecord | undefined): boolean =>
  health.dataKey === undefined ? record?.pid === health.pid : health.dataKey === ctx.dataKey;

const answersAs = async (ctx: Ctx, pid: number): Promise<boolean> => {
  const answer = await ctx.probe.health();
  return answer.kind === 'ours' && answer.health.pid === pid;
};

/** The record of a process we just started or verified, from its facts. */
const recordOf = (ctx: Ctx, facts: ProcessFacts): StudioRecord => {
  if (facts.exePath == null) {
    throw new AppError('INTERNAL', `Windows reports no exe path for PID ${String(facts.pid)}`);
  }
  return { pid: facts.pid, startedAt: facts.startedAt, exePath: facts.exePath, port: ctx.port };
};

/**
 * The error for a server that exited while starting: a database of a newer version and a first start after an update that could not
 * migrate (each its own exit code) are a `CONFLICT`, any other exit an `INTERNAL`; all name the console log.
 */
const exitedWhileStarting = (ctx: Ctx, pid: number, exitCode: number | null): AppError => {
  const log = ctx.spawner.consoleLog;
  if (exitCode === SERVER_EXIT_CODES.databaseNewer) {
    return new AppError(
      'CONFLICT',
      `The ${PRODUCT_NAME} server did not start: its database was written by a newer version of the app; see ${log}`,
      { details: { ...failure('database-newer', { pid, log }), exitCode } },
    );
  }
  if (exitCode === SERVER_EXIT_CODES.migrationFailed) {
    return new AppError(
      'CONFLICT',
      `The ${PRODUCT_NAME} server did not start: the update's first start could not migrate the database, and the copies taken before it were put back; see ${log}`,
      { details: { ...failure('migration-failed', { pid, log }), exitCode } },
    );
  }
  return new AppError(
    'INTERNAL',
    `The ${PRODUCT_NAME} server exited with code ${String(exitCode)} while starting; see ${log}`,
    { details: { ...failure('exited', { pid, log }), exitCode } },
  );
};

/**
 * The facts of a process we started, or undefined when it cannot be recorded or ended: gone
 * already, or listed with no exe path. A server that fails at once (a database of a newer
 * version exits in about a second) can be caught while it dies: under load Windows then reports
 * the PID with no exe path, which is no record to write and no process to end.
 */
const factsToKeep = async (ctx: Ctx, pid: number): Promise<ProcessFacts | undefined> => {
  const seen = pid > 0 ? await ctx.processes.describe(pid) : undefined;
  return seen?.exePath == null ? undefined : seen;
};

/**
 * Ends the server that never answered `/health` and says so. We started this PID a minute ago
 * and it never exited: it is ended after the facts check. The first look may have missed its exe
 * path (it was starting up or dying), so with none it looks once more.
 */
const stopHungServer = async (
  ctx: Ctx,
  pid: number,
  first: ProcessFacts | undefined,
): Promise<never> => {
  const target = first ?? (await factsToKeep(ctx, pid));
  if (target !== undefined) {
    await ctx.processes.terminate(target);
  }
  await ctx.records.remove();
  throw new AppError(
    'INTERNAL',
    `The ${PRODUCT_NAME} server did not answer /health within ${String(START_TIMEOUT_MS / 1000)} s and was stopped; see ${ctx.spawner.consoleLog}`,
    { details: failure('timeout', { pid, log: ctx.spawner.consoleLog }) },
  );
};

/**
 * Starts the server and writes its PID file at once, before it answers anything, so a second
 * `up` during the start finds it. Then waits for `/health`.
 */
const startServer = async (ctx: Ctx): Promise<StudioStatus> => {
  const child = await ctx.spawner.spawn();
  let exitCode: number | null | undefined;
  void child.exited.then((code) => {
    exitCode = code;
  });
  // Undefined when there is nothing to record yet: the wait below reports its exit, or the late
  // look after `/health` records it.
  const facts = await factsToKeep(ctx, child.pid);
  let record = facts === undefined ? undefined : recordOf(ctx, facts);
  if (record !== undefined) {
    await ctx.records.write(record);
  }
  const healthy = await until(
    ctx,
    START_TIMEOUT_MS,
    async () => exitCode !== undefined || answersAs(ctx, child.pid),
  );
  if (exitCode !== undefined) {
    await ctx.records.remove();
    throw exitedWhileStarting(ctx, child.pid, exitCode);
  }
  if (!healthy) return stopHungServer(ctx, child.pid, facts);
  if (record === undefined) {
    const late = await ctx.processes.describe(child.pid);
    if (late === undefined) {
      throw new AppError('INTERNAL', `Windows has no process with PID ${String(child.pid)}`);
    }
    record = recordOf(ctx, late);
    await ctx.records.write(record);
  }
  return running(ctx, child.pid, record);
};

/** A recorded server that still starts (or does not answer): wait for its `/health`. */
const joinRecorded = async (ctx: Ctx, record: StudioRecord): Promise<UpResult> => {
  if (await until(ctx, START_TIMEOUT_MS, () => answersAs(ctx, record.pid))) {
    return { ...running(ctx, record.pid, record), action: 'already-running', opened: false };
  }
  throw new AppError(
    'INTERNAL',
    `${PRODUCT_NAME} (PID ${String(record.pid)}) runs but does not answer ${ctx.url}/health; run "studio down" and try again`,
    { details: failure('busy', { pid: record.pid, log: ctx.spawner.consoleLog }) },
  );
};

/** Nothing answers `/health` as Onart: a recorded server still starting, a foreign holder, or free. */
const startOrJoin = async (
  ctx: Ctx,
  record: StudioRecord | undefined,
  answer: Probe,
): Promise<UpResult> => {
  if (record !== undefined) {
    if (isRecordedProcess(record, await ctx.processes.describe(record.pid))) {
      return joinRecorded(ctx, record);
    }
    await ctx.records.remove();
  }
  if (answer.kind === 'starting') {
    // "starting" from a process that is not the recorded one: someone else's 503.
    throw foreignAnswer(ctx, 503);
  }
  const holder = await ctx.processes.portOwner(ctx.port);
  if (holder !== undefined) {
    throw new AppError(
      'CONFLICT',
      `Port ${String(ctx.port)} is held by ${describeHolder(holder)}, not by ${PRODUCT_NAME}; close it or set ports.server in data/config.json`,
      {
        details: failure('port-held', {
          port: ctx.port,
          pid: holder.pid,
          exePath: holder.facts?.exePath ?? null,
        }),
      },
    );
  }
  return { ...(await startServer(ctx)), action: 'started', opened: false };
};

const alreadyRunning = (ctx: Ctx, pid: number, record: StudioRecord | undefined): UpResult => ({
  ...running(ctx, pid, record),
  action: 'already-running',
  opened: false,
});

/** Waits (≤ 60 s) for the start lock; the caller releases what it gets. */
const takeStartLock = async (ctx: Ctx): Promise<() => Promise<void>> => {
  let release: (() => Promise<void>) | undefined;
  const taken = await until(ctx, START_TIMEOUT_MS, async () => {
    release = await ctx.lock.tryAcquire();
    return release !== undefined;
  });
  if (!taken || release === undefined) {
    throw new AppError(
      'INTERNAL',
      `Another launcher has been starting ${PRODUCT_NAME} for ${String(START_TIMEOUT_MS / 1000)} s (${ctx.lock.file}); try again`,
      { details: failure('busy', { log: ctx.spawner.consoleLog }) },
    );
  }
  return release;
};

/**
 * Starts or joins the server under the start lock. The probe and the PID file are read again
 * once the lock is ours: the launcher that held it before us may have started the studio.
 */
const startLocked = async (ctx: Ctx): Promise<UpResult> => {
  const release = await takeStartLock(ctx);
  try {
    const record = await ctx.records.read();
    const answer = await ctx.probe.health();
    if (answer.kind === 'foreign') throw foreignAnswer(ctx, answer.status);
    if (answer.kind === 'ours') {
      return alreadyRunning(ctx, ownStudio(ctx, answer.health).pid, record);
    }
    return await startOrJoin(ctx, record, answer);
  } finally {
    await release();
  }
};

const up = async (ctx: Ctx, open: boolean): Promise<UpResult> => {
  const answer = await ctx.probe.health();
  if (answer.kind === 'foreign') throw foreignAnswer(ctx, answer.status);
  const result =
    answer.kind === 'ours'
      ? alreadyRunning(ctx, ownStudio(ctx, answer.health).pid, await ctx.records.read())
      : await startLocked(ctx);
  if (open) ctx.browser.open(ctx.url);
  return { ...result, opened: open };
};

/**
 * Ends the llama-server `llm.json` records, only if the process with that PID still has the recorded start time and exe
 * (`terminate` checks them again in its own script), and clears the record. A record whose process is gone
 * or was replaced is cleared without touching anything; a kill that fails keeps the record, so the studio's next start
 * reaps it. Never throws: the studio's own stop matters more.
 */
const endLlm = async (ctx: Ctx): Promise<void> => {
  try {
    const record = await ctx.llm?.read();
    if (record === undefined) {
      return;
    }
    const facts = await ctx.processes.describe(record.pid);
    if (facts !== undefined && isSameProcess(facts, record.facts)) {
      await ctx.processes.terminate(record.facts);
    }
    await ctx.llm?.clear();
  } catch {
    // keep llm.json: the next start of the studio reaps the process by the same record
  }
};

/** Kills the recorded PID only if it still is the recorded process (exe path, start time). */
const killRecorded = async (ctx: Ctx, record: StudioRecord): Promise<DownResult> => {
  const { processes } = ctx;
  await endLlm(ctx);
  const facts = await processes.describe(record.pid);
  // `terminate` re-checks the start time and exe in the same PowerShell script as the kill.
  if (
    facts === undefined ||
    !isRecordedProcess(record, facts) ||
    (await processes.terminate(facts)) === 'mismatch'
  ) {
    await ctx.records.remove();
    return { state: 'stopped', action: 'stopped', pid: record.pid };
  }
  if (!(await until(ctx, KILL_WAIT_MS, () => Promise.resolve(!ctx.isAlive(record.pid))))) {
    throw new AppError('INTERNAL', `PID ${String(record.pid)} survived the kill`);
  }
  await ctx.records.remove();
  return { state: 'stopped', action: 'killed', pid: record.pid };
};

/**
 * Which PID `down` waits for: the one answering `/health` when it is this folder's studio, else a recorded live process.
 * Another copy is stopped by nothing but its own explicit ask to make way (`reason`, never forced, refused while it works).
 * @throws {AppError} `CONFLICT` (`details.reason: 'other-copy'`) for another copy that is not asked to make way.
 */
const downTarget = async (
  ctx: Ctx,
  record: StudioRecord | undefined,
  force: boolean,
  reason: ShutdownReason | undefined,
): Promise<number | null> => {
  const answer = await ctx.probe.health();
  if (answer.kind === 'foreign') throw foreignAnswer(ctx, answer.status);
  if (answer.kind === 'ours') {
    const asked = reason === 'other-copy';
    if (!asked && !isOwnForDown(ctx, answer.health, record)) throw otherCopy(ctx, answer.health);
    await ctx.probe.shutdown(force && !asked, reason); // a refusal (the anonymous session lives, the studio works) leaves here: nothing is killed
    return answer.health.pid;
  }
  if (record !== undefined && isRecordedProcess(record, await ctx.processes.describe(record.pid))) {
    return record.pid;
  }
  return null;
};

const down = async (
  ctx: Ctx,
  force: boolean,
  reason: ShutdownReason | undefined,
): Promise<DownResult> => {
  const record = await ctx.records.read();
  const pid = await downTarget(ctx, record, force, reason);
  if (pid === null) {
    await ctx.records.remove();
    return { state: 'stopped', action: 'not-running', pid: null };
  }
  if (await until(ctx, STOP_GRACE_MS, () => Promise.resolve(!ctx.isAlive(pid)))) {
    await ctx.records.remove();
    return { state: 'stopped', action: 'stopped', pid };
  }
  if (record?.pid !== pid) {
    throw new AppError(
      'INTERNAL',
      `${PRODUCT_NAME} (PID ${String(pid)}) did not stop, and the PID file does not record it, so it is not killed; stop it by hand`,
      { details: { pid } },
    );
  }
  return killRecorded(ctx, record);
};

const status = async (ctx: Ctx): Promise<StudioStatus> => {
  const answer = await ctx.probe.health();
  if (answer.kind === 'foreign') throw foreignAnswer(ctx, answer.status);
  if (answer.kind === 'ours') return running(ctx, answer.health.pid, await ctx.records.read());
  return {
    state: 'stopped',
    url: ctx.url,
    port: ctx.port,
    pid: null,
    startedAt: null,
    uptimeMs: null,
    managed: false,
  };
};

/**
 * `studio up | down | status` over explicit ports. `up` never starts
 * a second server (a start takes the exclusive start lock first, so two launchers cannot race): an Onart server that answers `/health` is reused, one that is still
 * starting (the PID file is written right after the spawn; a 503 `starting` from that
 * process) is waited for, a foreign holder of the port is refused. `down` asks for
 * `system.shutdown` and kills only the PID its own PID file records, after re-checking that
 * PID's exe path and start time (the kill re-checks them again in its own script).
 */
export const makeLauncher = (deps: LauncherDeps): Launcher => {
  const ctx: Ctx = { ...deps, url: `http://127.0.0.1:${String(deps.port)}` };
  return {
    up: ({ open }) => up(ctx, open),
    down: (options) => down(ctx, options?.force === true, options?.reason),
    status: () => status(ctx),
    reap: () => reap(ctx),
  };
};
