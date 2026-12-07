import { AppError } from '@onart/contracts';

import { makeLauncher } from '../launcher/launcher.ts';

import type { LauncherDeps } from '../launcher/launcher.ts';
import type {
  Probe,
  RecordStore,
  ServerSpawner,
  StartLock,
  StudioRecord,
} from '../launcher/ports.ts';
import type { LlmRecord, PortOwner, ProcessFacts } from '@onart/core';

/** The executable every fake server process runs as. */
export const EXE = 'E:\\MyStudio\\node_modules\\.bin\\node.exe';
/** The time every world starts at. */
export const T0_MS = Date.UTC(2026, 9, 16, 10);
/** The fixed start time as an ISO string. */
export const T0 = new Date(T0_MS).toISOString();
/** The port the fake launcher works on. */
export const PORT = 9240;
/** The data-folder key of the fake launcher and of the servers it spawns. */
export const OWN_KEY = 'own-key';
/** The key of another copy of Onart. */
export const OTHER_KEY = 'other-key';

/** Process facts as Windows would report them. */
export const factsOf = (pid: number, exePath: string | null, startedAt: string): ProcessFacts => ({
  pid,
  parentPid: 1,
  exePath,
  commandLine: exePath,
  startedAt,
});

/** The knobs and counters of one {@link world}. */
const newState = () => ({
  probe: { kind: 'none' } as Probe,
  record: undefined as StudioRecord | undefined,
  /** `data/run/llm.json`: the llama-server this data dir started. */
  llmRecord: undefined as LlmRecord | undefined,
  portOwner: undefined as PortOwner | undefined,
  /** What a spawned server does: answer /health, exit, or hang. */
  spawnBehaviour: 'healthy' as 'healthy' | 'exits' | 'hangs' | 'slow',
  /** The exit code of a server that `exits`. */
  exitCode: 1,
  /** Whether another launcher holds the start lock (a test may release it from `tick`). */
  lockHeld: false,
  /** How many times the lock was taken and given back. */
  locksTaken: 0,
  locksReleased: 0,
  /** Whether `system.shutdown` really ends the server. */
  shutdownWorks: true,
  /** Whether an anonymous session lives: `system.shutdown` without force is then refused. */
  sessionLives: false,
  /** Whether the studio works: a stop another copy asks (`reason`) is then refused as busy. */
  studioWorks: false,
  spawned: 0,
  /** Called whenever the launcher sleeps (a hook to change the machine over time). */
  tick: undefined as ((nowMs: number) => void) | undefined,
});

type State = ReturnType<typeof newState>;

/** The start lock another launcher may hold. */
const fakeLock = (state: State): StartLock => ({
  file: 'E:\\data\\run\\start.lock',
  tryAcquire: () => {
    if (state.lockHeld) return Promise.resolve(undefined);
    state.lockHeld = true;
    state.locksTaken += 1;
    return Promise.resolve(() => {
      state.lockHeld = false;
      state.locksReleased += 1;
      return Promise.resolve();
    });
  },
});

/** The PID file in memory. */
const fakeRecords = (state: State): RecordStore => ({
  file: 'E:\\data\\run\\studio.pid',
  read: () => Promise.resolve(state.record),
  write: (record) => {
    state.record = record;
    return Promise.resolve();
  },
  remove: () => {
    state.record = undefined;
    return Promise.resolve();
  },
});

/** The spawner: what a started server does is `state.spawnBehaviour`. */
const fakeSpawner = (
  state: State,
  table: Map<number, ProcessFacts>,
  startProcess: (pid: number) => ProcessFacts,
): ServerSpawner => ({
  consoleLog: 'E:\\data\\logs\\server-console.log',
  spawn: () => {
    state.spawned += 1;
    const pid = 5000 + state.spawned;
    startProcess(pid);
    if (state.spawnBehaviour === 'healthy') {
      state.probe = {
        kind: 'ours',
        health: { ok: true, version: '0.0.0', build: 'dev', dataKey: OWN_KEY, pid },
      };
    }
    if (state.spawnBehaviour === 'slow') {
      // 503 "starting" for 3 s, then the real /health
      state.probe = { kind: 'starting' };
      state.tick = (nowMs) => {
        if (nowMs >= T0_MS + 3000) {
          state.probe = {
            kind: 'ours',
            health: { ok: true, version: '0.0.0', build: 'dev', pid },
          };
        }
      };
    }
    if (state.spawnBehaviour === 'exits') {
      table.delete(pid);
      return Promise.resolve({ pid, exited: Promise.resolve(state.exitCode) });
    }
    return Promise.resolve({ pid, exited: new Promise(() => undefined) });
  },
});

/** An in-memory machine: a process table, a studio that may answer, a PID file. */
export const world = () => {
  let now = T0_MS;
  const table = new Map<number, ProcessFacts>();
  const killed: number[] = [];
  const opened: string[] = [];
  const state = newState();
  const startProcess = (pid: number): ProcessFacts => {
    const facts = factsOf(pid, EXE, new Date(now).toISOString());
    table.set(pid, facts);
    return facts;
  };
  const deps: LauncherDeps = {
    port: PORT,
    dataKey: OWN_KEY,
    clock: { now: () => new Date(now) },
    sleep: (ms) => {
      now += ms;
      state.tick?.(now);
      return Promise.resolve();
    },
    isAlive: (pid) => table.has(pid),
    processes: {
      describe: (pid) => Promise.resolve(table.get(pid)),
      portOwner: () => Promise.resolve(state.portOwner),
      tree: (pid) => {
        const facts = table.get(pid);
        return Promise.resolve(facts === undefined ? [] : [facts]);
      },
      terminate: (expected) => {
        const current = table.get(expected.pid);
        if (current === undefined) return Promise.resolve('gone');
        if (current.startedAt !== expected.startedAt || current.exePath !== expected.exePath) {
          return Promise.resolve('mismatch');
        }
        killed.push(expected.pid);
        table.delete(expected.pid);
        return Promise.resolve('terminated');
      },
    },
    spawner: fakeSpawner(state, table, startProcess),
    probe: {
      health: () => Promise.resolve(state.probe),
      shutdown: (force, reason) => {
        if (state.studioWorks && reason !== undefined && !force) {
          return Promise.reject(
            new AppError('CONFLICT', 'the studio works', { details: { reason: 'busy' } }),
          );
        }
        if (state.sessionLives && !force) {
          return Promise.reject(
            new AppError('CONFLICT', 'an anonymous session is open', {
              details: { reason: 'anonymous' },
            }),
          );
        }
        if (state.shutdownWorks && state.probe.kind === 'ours') {
          table.delete(state.probe.health.pid);
          state.probe = { kind: 'none' };
        }
        return Promise.resolve(true);
      },
    },
    records: fakeRecords(state),
    lock: fakeLock(state),
    browser: { open: (url) => opened.push(url) },
    llm: {
      read: () => Promise.resolve(state.llmRecord),
      clear: () => {
        state.llmRecord = undefined;
        return Promise.resolve();
      },
    },
  };
  return { deps, state, table, killed, opened, startProcess, launcher: makeLauncher(deps) };
};
