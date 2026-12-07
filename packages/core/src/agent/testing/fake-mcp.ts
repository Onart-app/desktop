import type {
  McpLaunch,
  McpLauncher,
  McpProcessHandle,
  McpRecord,
  McpRecordStore,
} from '../application/ports.ts';
import type { PortProbe, ProcessFacts } from '../../processes/index.ts';

/** What the fake needs of the fake process table (`makeFakeProcessInfo`): to add the processes it starts and end them. */
interface FakeTable {
  add(facts: ProcessFacts, port?: number): void;
  remove(pid: number): void;
  /** Port → listening PID: what a connection to a port would find. */
  readonly listeners: ReadonlyMap<number, number>;
  readonly killHooks: Map<number, () => void>;
}

/** How the fake answers one start: serve the port, serve nothing, or exit at once with a code. */
export type FakeMcpStep = 'listen' | 'silent' | { readonly exit: number | null };

/** One MCP server process the fake started. */
export interface FakeMcpRun {
  readonly launch: McpLaunch;
  readonly pid: number;
  /** The `--port` of its arguments. */
  readonly port: number;
  stdinClosed: boolean;
  alive: boolean;
  /** Ends it with `code`, as a crash or an exit would. */
  exit(code: number | null): void;
}

/** The fake machine for the MCP supervisor: launcher, probe and record in one. */
export interface FakeMcp {
  readonly launcher: McpLauncher;
  readonly probe: PortProbe;
  readonly records: McpRecordStore & { current: McpRecord | undefined };
  readonly runs: FakeMcpRun[];
}

/** What `makeFakeMcp` is built from. */
export interface FakeMcpOptions {
  readonly table: FakeTable;
  /** Answers per start, in order; once used up, every start listens. */
  readonly script?: FakeMcpStep[];
  /** Whether a closed stdin ends the process (the real watchdog does); `false` forces the kill path. Default `true`. */
  readonly exitOnStdinClose?: boolean;
  /** The first PID; 4000. */
  readonly firstPid?: number;
}

const portOf = (launch: McpLaunch): number => {
  const at = launch.args.indexOf('--port');
  return Number(launch.args[at + 1]);
};

const factsOf = (pid: number, n: number, launch: McpLaunch): ProcessFacts => ({
  pid,
  parentPid: 1,
  exePath: launch.exe,
  commandLine: [launch.exe, ...launch.args].join(' '),
  startedAt: `2026-10-19T10:00:${String(n).padStart(2, '0')}.000Z`,
});

/** What the script says to do with a started process that does not serve: nothing, or exit at once. */
const applyStep = (step: FakeMcpStep, run: FakeMcpRun): void => {
  if (step !== 'listen' && step !== 'silent') {
    run.exit(step.exit);
  }
};

/** One process of the fake: its levers, and the promise its handle hands out. */
const makeRun = (
  launch: McpLaunch,
  pid: number,
  table: FakeTable,
): { readonly run: FakeMcpRun; readonly exited: Promise<{ code: number | null }> } => {
  let settle: (code: number | null) => void = () => undefined;
  const exited = new Promise<{ code: number | null }>((resolve) => {
    settle = (code) => {
      resolve({ code });
    };
  });
  const run: FakeMcpRun = {
    launch,
    pid,
    port: portOf(launch),
    stdinClosed: false,
    alive: true,
    exit: (code) => {
      if (run.alive) {
        run.alive = false;
        table.remove(pid);
        settle(code);
      }
    },
  };
  return { run, exited };
};

/** The handle of a fake process: closing its stdin ends it unless the fake ignores stdin. */
const handleOf = (
  run: FakeMcpRun,
  exited: Promise<{ code: number | null }>,
  exitOnStdinClose: boolean,
): McpProcessHandle => ({
  pid: run.pid,
  exited: () => exited,
  closeStdin: () => {
    run.stdinClosed = true;
    if (exitOnStdinClose) {
      run.exit(0);
    }
  },
});

/**
 * A fake launcher, probe and record over the fake process table. Each start adds a process (PID 4000 + n) that listens on its
 * `--port` unless the script says otherwise; closing its stdin, or a verified kill, ends it. Never spawns anything.
 */
export const makeFakeMcp = (options: FakeMcpOptions): FakeMcp => {
  const { table, exitOnStdinClose = true, firstPid = 4000 } = options;
  const script = [...(options.script ?? [])];
  const runs: FakeMcpRun[] = [];
  const records: FakeMcp['records'] = {
    current: undefined,
    read: () => Promise.resolve(records.current),
    write: (record) => {
      records.current = record;
      return Promise.resolve();
    },
    clear: () => {
      records.current = undefined;
      return Promise.resolve();
    },
  };
  const launcher: McpLauncher = {
    start: (launch) => {
      const step = script.shift() ?? 'listen';
      const pid = firstPid + runs.length;
      const facts = factsOf(pid, runs.length, launch);
      const { run, exited } = makeRun(launch, pid, table);
      runs.push(run);
      table.add(facts, step === 'listen' ? run.port : undefined);
      table.killHooks.set(pid, () => {
        run.exit(null);
      });
      applyStep(step, run);
      return Promise.resolve({ handle: handleOf(run, exited, exitOnStdinClose), facts });
    },
  };
  const probe: PortProbe = {
    // anything in the table that listens answers a connection: a run that serves, or a foreign listener
    listening: (port) => Promise.resolve(table.listeners.has(port)),
  };
  return { launcher, probe, records, runs };
};
