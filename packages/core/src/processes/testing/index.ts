// The processes module's fakes: a fake process table and an instant sleep.

import type { ProcessFacts } from '../domain/process-facts.ts';
import type { ProcessInfo, Sleep } from '../application/ports.ts';

/** A `ProcessInfo` fake over a mutable table; `terminated` lists every PID it killed. */
export interface FakeProcessInfo extends ProcessInfo {
  readonly processes: Map<number, ProcessFacts>;
  /** Port → listening PID. */
  readonly listeners: Map<number, number>;
  readonly terminated: number[];
  /** Called when `terminate` kills that PID (a fake engine ends its run there). */
  readonly killHooks: Map<number, () => void>;
  /** Adds a live process (and its port, if any). */
  add(facts: ProcessFacts, port?: number): void;
  /** Removes a process and the ports it listened on, as if it exited. */
  remove(pid: number): void;
}

/** Builds an empty `FakeProcessInfo`. */
export const makeFakeProcessInfo = (): FakeProcessInfo => {
  const processes = new Map<number, ProcessFacts>();
  const listeners = new Map<number, number>();
  const terminated: number[] = [];
  const killHooks = new Map<number, () => void>();
  const remove = (pid: number): void => {
    processes.delete(pid);
    for (const [port, owner] of listeners) {
      if (owner === pid) {
        listeners.delete(port);
      }
    }
  };
  const tree = (pid: number): ProcessFacts[] => {
    const root = processes.get(pid);
    if (root === undefined) {
      return [];
    }
    const children = [...processes.values()].filter((facts) => facts.parentPid === pid);
    return [root, ...children.flatMap((child) => tree(child.pid))];
  };
  return {
    processes,
    listeners,
    terminated,
    killHooks,
    add: (facts, port) => {
      processes.set(facts.pid, facts);
      if (port !== undefined) {
        listeners.set(port, facts.pid);
      }
    },
    remove,
    describe: (pid) => Promise.resolve(processes.get(pid)),
    portOwner: (port) => {
      const pid = listeners.get(port);
      return Promise.resolve(pid === undefined ? undefined : { pid, facts: processes.get(pid) });
    },
    tree: (pid) => Promise.resolve(tree(pid)),
    terminate: (expected) => {
      const current = processes.get(expected.pid);
      if (current === undefined) {
        return Promise.resolve('gone');
      }
      if (current.startedAt !== expected.startedAt || current.exePath !== expected.exePath) {
        return Promise.resolve('mismatch');
      }
      terminated.push(expected.pid);
      remove(expected.pid);
      killHooks.get(expected.pid)?.();
      return Promise.resolve('terminated');
    },
  };
};

/** A `Sleep` that returns at once (after a macrotask, so settled promises win a race). */
export const instantSleep: Sleep = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
