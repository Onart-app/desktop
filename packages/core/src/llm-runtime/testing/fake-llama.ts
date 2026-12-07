import type { PortProbe, ProcessFacts, ProcessInfo } from '../../processes/index.ts';
import type { LlmLauncher, LlmLaunch, LlmLogReader, LlmProbe } from '../application/ports.ts';

// A fake llama-server for the supervisor's and the runtime's tests: a launcher, a health probe, a log reader and a
// process table that agree with each other. Nothing spawns; time is the test's. The real thing is `infra/llm`.

/** How one start of the fake behaves; the scripts are used in order, then every start is ready after one `loading` poll. */
export interface FakeLlamaScript {
  /** Health answers `loading` this many times, then `ready` (default 1). */
  readonly loadingPolls?: number;
  /** Health answers `loading` for ever: a model that never finishes loading. */
  readonly neverReady?: boolean;
  /** The process ends right after the spawn with this code, writing `log` first. */
  readonly exit?: { readonly code: number | null };
  /** The spawn itself throws this message (no such file, access denied). */
  readonly spawnError?: string;
  /** Text the process writes to the log at start. */
  readonly log?: string;
}

/** One process the fake started and the levers a test pulls. */
export interface FakeLlamaRun {
  readonly pid: number;
  readonly port: number;
  readonly launch: LlmLaunch;
  readonly facts: ProcessFacts;
  /** The size of the log when this run began: what the supervisor reads failure words from. */
  readonly logOffset: number;
  /** True once the process ended, by a crash, an exit or a verified kill. */
  exited: boolean;
  /** Health answers `loading` for this many polls, then `ready` (`Infinity`: never ready). A test may change it. */
  loadingPolls: number;
  /** How often health was asked. */
  polls: number;
  /** Ends the process as a crash would: writes `log`, answers `down`, settles `exited()`. */
  crash(code?: number | null, log?: string): void;
}

/** The fake's process table: what Windows would say about the processes and the ports. */
export interface FakeProcessTable extends ProcessInfo {
  /** Every PID `terminate` ended. */
  readonly terminated: number[];
  /** Adds a process that is not ours (a foreign llama-server, the user's), optionally listening on `port`. */
  addForeign(facts: ProcessFacts, port?: number): void;
  /** Whether a PID is alive. */
  alive(pid: number): boolean;
}

/** The fake llama-server world. */
export interface FakeLlama {
  readonly launcher: LlmLauncher;
  readonly probe: LlmProbe;
  readonly logs: LlmLogReader;
  readonly info: FakeProcessTable;
  /** Listening is what the table's `portOwner` finds. */
  readonly portProbe: PortProbe;
  /** Every process started, in order. */
  readonly runs: FakeLlamaRun[];
  /** Behaviours for the next starts, in order. */
  readonly scripts: FakeLlamaScript[];
  /** The processes whose log the launcher was asked to keep within its bound (`keepLog`), in order. */
  readonly keptLogs: { readonly logFile: string; readonly pid: number }[];
  /** Every health poll's port, in order. */
  readonly polled: number[];
  /** Appends text to the log file. */
  writeLog(text: string): void;
  /** The log's text now. */
  logText(): string;
  /** The facts a fake process has, for a record a test writes by hand. */
  factsOf(pid: number, exe: string, startedAt?: string): ProcessFacts;
}

const INITIAL_PID = 7000;

const sameFacts = (a: ProcessFacts, b: ProcessFacts): boolean =>
  a.startedAt === b.startedAt && a.exePath === b.exePath;

/** What the pieces of the fake share. */
interface State {
  readonly processes: Map<number, ProcessFacts>;
  readonly listeners: Map<number, number>;
  readonly killHooks: Map<number, () => void>;
  readonly terminated: number[];
  readonly runs: FakeLlamaRun[];
  readonly scripts: FakeLlamaScript[];
  readonly keptLogs: { readonly logFile: string; readonly pid: number }[];
  readonly polled: number[];
  log: string;
  nextPid: number;
}

const makeProcessTable = (state: State): FakeProcessTable => ({
  terminated: state.terminated,
  addForeign: (facts, port) => {
    state.processes.set(facts.pid, facts);
    if (port !== undefined) {
      state.listeners.set(port, facts.pid);
    }
  },
  alive: (pid) => state.processes.has(pid),
  describe: (pid) => Promise.resolve(state.processes.get(pid)),
  portOwner: (port) => {
    const pid = state.listeners.get(port);
    return Promise.resolve(
      pid === undefined ? undefined : { pid, facts: state.processes.get(pid) },
    );
  },
  tree: (pid) => {
    const root = state.processes.get(pid);
    return Promise.resolve(root === undefined ? [] : [root]);
  },
  terminate: (expected) => {
    const current = state.processes.get(expected.pid);
    if (current === undefined) {
      return Promise.resolve('gone');
    }
    if (!sameFacts(current, expected)) {
      return Promise.resolve('mismatch');
    }
    state.terminated.push(expected.pid);
    state.killHooks.get(expected.pid)?.();
    return Promise.resolve('terminated');
  },
});

const factsOf = (
  pid: number,
  exe: string,
  startedAt = '2026-10-19T10:00:00.000Z',
): ProcessFacts => ({
  pid,
  parentPid: 1,
  exePath: exe,
  commandLine: exe,
  startedAt,
});

/** The polls a start answers "loading" before it answers ready. */
const pollsOf = (script: FakeLlamaScript): number =>
  script.neverReady === true ? Infinity : (script.loadingPolls ?? 1);

/** Ends `run` (once) with `code`, appending `text` to the log and freeing its pid and port. */
const crashOf =
  (
    state: State,
    run: () => FakeLlamaRun,
    settle: (value: { code: number | null }) => void,
  ): FakeLlamaRun['crash'] =>
  (code = 1, text) => {
    const self = run();
    if (self.exited) {
      return;
    }
    state.log += text ?? '';
    self.exited = true;
    state.processes.delete(self.pid);
    if (state.listeners.get(self.port) === self.pid) {
      state.listeners.delete(self.port);
    }
    settle({ code });
  };

/** One process of the fake: alive until it crashes or a verified kill ends it. */
const makeRun = (
  state: State,
  launch: LlmLaunch,
  script: FakeLlamaScript,
  settle: (value: { code: number | null }) => void,
): FakeLlamaRun => {
  state.nextPid += 1;
  const pid = state.nextPid;
  const port = Number(launch.args[launch.args.indexOf('--port') + 1]);
  const stamp = `${String(state.runs.length % 60).padStart(2, '0')}.${String(pid % 1000).padStart(3, '0')}`;
  const facts: ProcessFacts = {
    ...factsOf(pid, launch.exe, `2026-10-19T10:00:${stamp}Z`),
    commandLine: [launch.exe, ...launch.args].join(' '),
  };
  const run: FakeLlamaRun = {
    pid,
    port,
    launch,
    facts,
    logOffset: state.log.length,
    exited: false,
    loadingPolls: pollsOf(script),
    polls: 0,
    crash: crashOf(state, () => run, settle),
  };
  state.killHooks.set(pid, () => {
    run.crash(null);
  });
  state.processes.set(pid, facts);
  state.listeners.set(port, pid);
  state.runs.push(run);
  state.log += script.log ?? '';
  if (script.exit !== undefined) {
    run.crash(script.exit.code);
  }
  return run;
};

const makeLauncher = (state: State): LlmLauncher => ({
  keepLog: (logFile, pid) => {
    state.keptLogs.push({ logFile, pid });
  },
  start: (launch) => {
    const script = state.scripts.shift() ?? {};
    if (script.spawnError !== undefined) {
      return Promise.reject(new Error(script.spawnError));
    }
    let settle: (value: { code: number | null }) => void = () => undefined;
    const done = new Promise<{ code: number | null }>((resolve) => {
      settle = resolve;
    });
    const run = makeRun(state, launch, script, settle);
    return Promise.resolve({
      handle: { pid: run.pid, exited: () => done },
      facts: run.facts,
      logOffset: run.logOffset,
    });
  },
});

const makeProbe = (state: State): LlmProbe => ({
  health: (port) => {
    state.polled.push(port);
    const run = [...state.runs].reverse().find((item) => item.port === port && !item.exited);
    if (run === undefined) {
      return Promise.resolve('down');
    }
    run.polls += 1;
    return Promise.resolve(run.polls > run.loadingPolls ? 'ready' : 'loading');
  },
});

const makeLogs = (state: State): LlmLogReader => ({
  tail: (_file, fromOffset, maxBytes) =>
    Promise.resolve(
      fromOffset > state.log.length ? '' : state.log.slice(fromOffset).slice(-maxBytes),
    ),
});

/** Builds a fake llama-server world with an empty log and no process. */
export const makeFakeLlama = (): FakeLlama => {
  const state: State = {
    processes: new Map(),
    listeners: new Map(),
    killHooks: new Map(),
    terminated: [],
    runs: [],
    scripts: [],
    keptLogs: [],
    polled: [],
    log: '',
    nextPid: INITIAL_PID,
  };
  return {
    launcher: makeLauncher(state),
    probe: makeProbe(state),
    logs: makeLogs(state),
    info: makeProcessTable(state),
    portProbe: { listening: (port) => Promise.resolve(state.listeners.has(port)) },
    runs: state.runs,
    scripts: state.scripts,
    keptLogs: state.keptLogs,
    polled: state.polled,
    writeLog: (text) => {
      state.log += text;
    },
    logText: () => state.log,
    factsOf,
  };
};

/** A clock and a sleep that agree: `sleep(ms)` moves `now` forward and resolves, so timeouts need no waiting. */
export interface SteppedTime {
  readonly clock: { now(): Date };
  readonly sleep: (ms: number) => Promise<void>;
  /** Moves time forward by hand. */
  advance(ms: number): void;
  /** Epoch milliseconds now. */
  readonly nowMs: () => number;
}

/** Builds a {@link SteppedTime} starting at `startIso`. */
export const makeSteppedTime = (startIso = '2026-10-19T12:00:00.000Z'): SteppedTime => {
  let now = new Date(startIso).getTime();
  return {
    clock: { now: () => new Date(now) },
    sleep: (ms) => {
      now += ms;
      return Promise.resolve();
    },
    advance: (ms) => {
      now += ms;
    },
    nowMs: () => now,
  };
};
