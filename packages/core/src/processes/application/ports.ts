import type { ProcessFacts } from '../domain/process-facts.ts';

/**
 * The machine's process table: facts by PID, the owner of a listening port, a
 * process tree, and a kill that re-checks the facts first. Infra reads it through
 * PowerShell CIM; foreign processes are only ever read.
 */
export interface ProcessInfo {
  /** Facts of a live process, or undefined when no process has this PID. */
  describe(pid: number): Promise<ProcessFacts | undefined>;
  /** Who listens on `port` (any local address), or undefined when the port is free. */
  portOwner(port: number): Promise<PortOwner | undefined>;
  /** The process and all its live descendants, the root first; empty when it is gone. */
  tree(pid: number): Promise<ProcessFacts[]>;
  /**
   * Ends `expected.pid` only while it is still that process (same start time and exe):
   * `mismatch` when the PID now belongs to someone else, `gone` when nothing has it.
   */
  terminate(expected: ProcessFacts): Promise<'terminated' | 'gone' | 'mismatch'>;
}

/**
 * Asks whether something accepts connections on `127.0.0.1:<port>` (a TCP connection, no process table, no PowerShell).
 * Never throws: a refused connection, a timeout or an abort is `false`.
 */
export interface PortProbe {
  listening(port: number, signal?: AbortSignal): Promise<boolean>;
}

/** A port's listener: its PID and, unless Windows hides it or it just exited, its facts. */
export interface PortOwner {
  readonly pid: number;
  readonly facts: ProcessFacts | undefined;
}

/** Waits `ms` milliseconds; tests pass one that returns at once. */
export type Sleep = (ms: number) => Promise<void>;
