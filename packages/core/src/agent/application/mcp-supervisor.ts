import { mcpUrl, MCP_PORT_BUSY_EXIT } from '@onart/contracts';

import {
  MCP_KILL_WAIT_MS,
  MCP_POLL_MS,
  MCP_READY_TIMEOUT_MS,
  MCP_STDIN_GRACE_MS,
  mcpBackoffMs,
  nextMcpState,
  recordMcpCrash,
} from '../domain/mcp-lifecycle.ts';

import {
  endByFacts,
  endsWithin,
  killRun,
  makeSerialLane,
  quietly,
  reapRecordedProcess,
  unattached,
} from '../../processes/index.ts';

import type { Killable, PortProbe, ProcessInfo, SerialLane, Sleep } from '../../processes/index.ts';
import type { Clock } from '../../system/index.ts';
import type { McpEvent } from '../domain/mcp-lifecycle.ts';
import type { McpLaunch, McpLauncher, McpProcessHandle, McpRecordStore } from './ports.ts';
import type { AgentMcpFailure, AgentMcpState, AgentStatus } from '@onart/contracts';

/** The switch and the port as the settings hold them now. */
export interface McpSwitch {
  readonly enabled: boolean;
  readonly port: number;
}

/** What `makeMcpSupervisor` needs. */
export interface McpSupervisorDeps {
  readonly launcher: McpLauncher;
  readonly probe: PortProbe;
  readonly records: McpRecordStore;
  readonly info: ProcessInfo;
  readonly clock: Clock;
  readonly sleep: Sleep;
  /** The settings `agent.mcp.*` in force, read at each look: they are live. */
  readonly config: () => McpSwitch;
  /** What to run for a port; `undefined` when this studio has nothing to run (a build without the CLI, a test's studio): `no-cli`. */
  readonly launch: (port: number) => McpLaunch | undefined;
  /** The state, the reason or the port changed: the runtime publishes `agent.mcp`. */
  readonly onChange: () => void;
  /** Hears a failure that is no state of ours (a record that could not be cleared, a spawn that threw). */
  readonly onError?: ((error: unknown) => void) | undefined;
}

/** The studio's one MCP server process: starts it when the switch is on, watches it, ends it, and remembers what it failed at. */
export interface McpSupervisor {
  /** The switch, where the server stands and its address (`agent.status`). */
  status(): AgentStatus;
  /**
   * Makes the process match the settings: the switch on starts it (or moves it to a new port), off ends it. A start that
   * failed stays failed for that port until the switch or the port changes; a start in progress is cut short. Resolves
   * once the process is ready or failed — callers on a request path do not wait for it.
   */
  apply(): Promise<void>;
  /**
   * At boot: ends a process the record names (a crashed studio left it), after `terminate` re-checks its facts; starts nothing. A
   * process that cannot be ended keeps its record and the first start refuses to run beside it.
   */
  reap(): Promise<void>;
  /** {@link reap}, then {@link apply}: the whole boot, resolving once the server is ready or failed. */
  boot(): Promise<void>;
  /** At shutdown: ends the process (stdin closed, then a verified kill) and cancels any pending restart. */
  stop(): Promise<void>;
  /**
   * «Спробувати знову»: forgets a sticky failure of the port in force and starts afresh, resolving once the
   * process is ready or failed again. Only a `failed` state is touched: a server that is off, starting or listening is left
   * as it is, so a double press never restarts a healthy one. The answer is the status after the attempt.
   */
  retry(): Promise<AgentStatus>;
  /**
   * Ends the process and starts it afresh under what `launch` gives now, when the switch is on: for a change of what the child
   * reads only at its start (the studio's address). A sticky failure of the port stays. Resolves once the process is ready or
   * failed.
   */
  restart(): Promise<void>;
  /** Resolves when everything queued so far has finished (tests; shutdown). */
  settled(): Promise<void>;
}

/** A process we started. */
interface Run extends Killable<McpProcessHandle> {
  readonly port: number;
  readonly handle: McpProcessHandle;
  /** Its exit code (`null`: a signal or a kill). */
  code: number | null | undefined;
}

/** Everything the supervisor's functions share. */
interface Context {
  readonly deps: McpSupervisorDeps;
  state: AgentMcpState;
  reason: AgentMcpFailure | undefined;
  run: Run | undefined;
  /** The port the sticky failure belongs to. */
  failedPort: number | undefined;
  crashes: readonly number[];
  /** A process a kill could not end: its record stays, so no second server starts beside it. */
  stuck: Killable<McpProcessHandle> | undefined;
  /** Raised by every `apply` and `stop`: a pending restart or a start in progress of an older epoch gives way. */
  epoch: number;
  /** Aborts the start in progress. */
  cut: AbortController | undefined;
  /** One state change at a time. */
  readonly lane: SerialLane;
}

const move = (ctx: Context, event: McpEvent): void => {
  ctx.state = nextMcpState(ctx.state, event);
  ctx.deps.onChange();
};

const statusOf = (ctx: Context): AgentStatus => {
  const { enabled, port } = ctx.deps.config();
  // a port move under way: the process that listens is on the old port (or already gone), never on this one
  const moving = enabled && ctx.state === 'listening' && ctx.run?.port !== port;
  return {
    enabled,
    state: moving ? 'starting' : ctx.state,
    port,
    url: mcpUrl(port),
    ...(ctx.state === 'failed' && ctx.reason !== undefined ? { reason: ctx.reason } : {}),
  };
};

/** Asks the process to go by closing its stdin, then ends it by a verified kill if it stays; `true` once it is gone. */
const endProcess = async (ctx: Context, run: Killable<McpProcessHandle>): Promise<boolean> => {
  const { deps } = ctx;
  if (run.handle !== undefined) {
    run.handle.closeStdin();
    if (await endsWithin(run.handle, MCP_STDIN_GRACE_MS, deps.sleep)) {
      return true;
    }
  }
  if (!(await endByFacts(deps, run.facts))) {
    return false;
  }
  return run.handle === undefined || endsWithin(run.handle, MCP_KILL_WAIT_MS, deps.sleep);
};

/** Ends the process by its stdin, then a verified kill; the record is cleared once it is gone, see `killRun`. */
const kill = (ctx: Context, run: Killable<McpProcessHandle>): Promise<boolean> =>
  killRun(ctx, ctx.deps, run, () => endProcess(ctx, run));

/** A start that did not work: the state is `failed` and sticky for this port. */
const fail = (ctx: Context, port: number, reason: AgentMcpFailure): void => {
  ctx.reason = reason;
  ctx.failedPort = port;
  move(ctx, 'fail');
};

const clearFailure = (ctx: Context): void => {
  ctx.reason = undefined;
  ctx.failedPort = undefined;
  ctx.crashes = [];
};

/** Ends the running process, if any; the state is the caller's to set. */
const dropRun = async (ctx: Context): Promise<void> => {
  const ending = ctx.run;
  if (ending !== undefined) {
    await kill(ctx, ending);
    if (ctx.run === ending) {
      ctx.run = undefined;
    }
  }
};

/** Ends the running process (if any), forgets every failure and leaves the state `off`. */
const stopRun = async (ctx: Context): Promise<void> => {
  await dropRun(ctx);
  clearFailure(ctx);
  if (ctx.state !== 'off') {
    move(ctx, 'stop');
  }
};

/**
 * Whether anything listens on the port already: a foreign owner is never touched. The probe's connection answers at once;
 * the process table (a PowerShell call, seconds and more on a loaded PC) would hold every start for nothing — no owner is
 * needed, and the child's own `port-busy` exit still tells a listener the probe missed.
 */
const portTaken = (ctx: Context, port: number): Promise<boolean> => ctx.deps.probe.listening(port);

const watchExit = (ctx: Context, run: Run): void => {
  void run.handle.exited().then(({ code }) => {
    run.exited = true;
    run.code = code;
    if (!run.planned && ctx.run === run && ctx.state === 'listening') {
      void ctx.lane.run(() => crashed(ctx, run));
    }
  });
};

/** How a start ended. */
type Waited = 'listening' | 'exited' | 'timeout' | 'cut';

/** Waits until the port answers, the process exits, the time is up or the start is cut short. */
const waitListening = async (ctx: Context, run: Run, cut: AbortSignal): Promise<Waited> => {
  const { deps } = ctx;
  const deadline = deps.clock.now().getTime() + MCP_READY_TIMEOUT_MS;
  for (;;) {
    if (cut.aborted) {
      return 'cut';
    }
    if (run.exited) {
      return 'exited';
    }
    if (await deps.probe.listening(run.port, cut)) {
      return 'listening';
    }
    if (deps.clock.now().getTime() >= deadline) {
      return 'timeout';
    }
    await deps.sleep(MCP_POLL_MS);
  }
};

/**
 * The process ended without being asked: `port-busy` for the CLI's exit code for a taken port, else a crash is counted and
 * the process restarted after a back-off (1 s, 2 s, 4 s …), or at the third exit in ten minutes the state is `failed`.
 */
const crashed = async (ctx: Context, run: Run): Promise<void> => {
  if (ctx.run !== run) {
    return;
  }
  const gone = await kill(ctx, run);
  ctx.run = undefined;
  if (!gone) {
    fail(ctx, run.port, 'other');
    return;
  }
  if (run.code === MCP_PORT_BUSY_EXIT) {
    fail(ctx, run.port, 'port-busy');
    return;
  }
  const counted = recordMcpCrash(ctx.crashes, ctx.deps.clock.now().getTime());
  ctx.crashes = counted.crashes;
  if (counted.tooMany) {
    fail(ctx, run.port, 'crashed');
    return;
  }
  move(ctx, 'spawn');
  restartLater(ctx, mcpBackoffMs(counted.crashes.length));
};

/** Looks again at the settings after `ms`, unless an `apply` or a `stop` came in between. */
const restartLater = (ctx: Context, ms: number): void => {
  const epoch = ctx.epoch;
  void ctx.deps.sleep(ms).then(() =>
    ctx.lane.run(async () => {
      if (ctx.epoch === epoch) {
        await reconcile(ctx);
      }
    }),
  );
};

const spawn = async (ctx: Context, launch: McpLaunch, port: number): Promise<Run> => {
  const started = await ctx.deps.launcher.start(launch);
  const run: Run = {
    port,
    handle: started.handle,
    facts: started.facts,
    exited: false,
    code: undefined,
    planned: false,
  };
  watchExit(ctx, run);
  return run;
};

/** After the wait: the state the start came to. */
const settle = async (ctx: Context, run: Run, waited: Waited): Promise<void> => {
  if (waited === 'listening') {
    move(ctx, 'listen');
    return;
  }
  if (waited === 'exited') {
    return crashed(ctx, run);
  }
  await kill(ctx, run);
  ctx.run = undefined;
  if (waited === 'timeout') {
    fail(ctx, run.port, 'not-ready');
  }
};

const start = async (ctx: Context, port: number): Promise<void> => {
  const { deps } = ctx;
  if (ctx.stuck !== undefined && !(await kill(ctx, ctx.stuck))) {
    fail(ctx, port, 'other'); // the record still names a live server: a second one would orphan it
    return;
  }
  const launch = deps.launch(port);
  if (launch === undefined) {
    fail(ctx, port, 'no-cli');
    return;
  }
  if (await portTaken(ctx, port)) {
    fail(ctx, port, 'port-busy');
    return;
  }
  let run: Run;
  try {
    run = await spawn(ctx, launch, port);
  } catch (error) {
    deps.onError?.(error);
    fail(ctx, port, 'other');
    return;
  }
  ctx.run = run;
  await quietly(ctx.deps.onError, () =>
    deps.records.write({
      pid: run.facts.pid,
      facts: run.facts,
      port,
      startedAt: deps.clock.now().toISOString(),
    }),
  );
  move(ctx, 'spawn');
  const cut = new AbortController();
  ctx.cut = cut;
  const waited = await waitListening(ctx, run, cut.signal);
  ctx.cut = undefined;
  await settle(ctx, run, waited);
};

/** Makes the process match the settings, once: see {@link McpSupervisor.apply}. */
const reconcile = async (ctx: Context): Promise<void> => {
  const { enabled, port } = ctx.deps.config();
  if (!enabled) {
    const wasOff = ctx.state === 'off';
    await stopRun(ctx);
    if (wasOff) {
      ctx.deps.onChange(); // nothing moved, but the port and the address may have: the section shows them
    }
    return;
  }
  const live = ctx.run !== undefined && !ctx.run.exited && ctx.run.port === port;
  if (live || (ctx.state === 'failed' && ctx.failedPort === port)) {
    ctx.deps.onChange();
    return;
  }
  await dropRun(ctx);
  if (ctx.state === 'failed') {
    clearFailure(ctx); // a failure of another port: this one starts afresh
  }
  await start(ctx, port);
};

/** Cuts a start in progress and any pending restart short, then queues {@link reconcile}. */
const apply = (ctx: Context): Promise<void> => {
  ctx.epoch += 1;
  ctx.cut?.abort();
  return ctx.lane.run(() => reconcile(ctx));
};

/** Ends the running process and makes it match the settings again: see {@link McpSupervisor.restart}. */
const restart = (ctx: Context): Promise<void> => {
  ctx.epoch += 1;
  ctx.cut?.abort();
  return ctx.lane.run(async () => {
    await dropRun(ctx);
    await reconcile(ctx);
  });
};

/** Forgets the failure and starts again when (and only when) the state is `failed`: see {@link McpSupervisor.retry}. */
const retry = (ctx: Context): Promise<AgentStatus> => {
  if (ctx.state !== 'failed') {
    // a start or a pending restart is already on its way: cutting it would leave `starting` with no process
    return ctx.lane.run(() => Promise.resolve(statusOf(ctx)));
  }
  ctx.epoch += 1;
  ctx.cut?.abort();
  return ctx.lane.run(async () => {
    if (ctx.state === 'failed') {
      clearFailure(ctx); // failedPort gone: `reconcile` no longer treats the port as sticky and starts afresh
      await reconcile(ctx);
    }
    return statusOf(ctx);
  });
};

/** Ends a process the record of a crashed studio names, after `terminate` re-checks its facts. */
const reap = async (ctx: Context): Promise<void> => {
  const left = await reapRecordedProcess(ctx.deps);
  if (left !== undefined) {
    ctx.stuck = unattached(left); // it still lives and its record stays: `start` retries the kill
  }
};

/**
 * Builds the supervisor of the MCP server: one `onart mcp --http` child at a time, ours only by the record in
 * `mcp.json`, started when the switch is on and ended by a closed stdin or a verified kill, never by name. A taken port is the
 * state `failed` (`port-busy`) with the switch still on; it never touches the process that holds it.
 */
export const makeMcpSupervisor = (deps: McpSupervisorDeps): McpSupervisor => {
  const ctx: Context = {
    deps,
    state: 'off',
    reason: undefined,
    run: undefined,
    failedPort: undefined,
    crashes: [],
    stuck: undefined,
    epoch: 0,
    cut: undefined,
    lane: makeSerialLane(),
  };
  return {
    status: () => statusOf(ctx),
    apply: () => apply(ctx),
    retry: () => retry(ctx),
    restart: () => restart(ctx),
    reap: () => ctx.lane.run(() => reap(ctx)),
    boot: async () => {
      await ctx.lane.run(() => reap(ctx));
      await apply(ctx);
    },
    stop: () => {
      ctx.epoch += 1;
      ctx.cut?.abort();
      return ctx.lane.run(() => stopRun(ctx));
    },
    settled: async () => {
      await ctx.lane.settled();
    },
  };
};
