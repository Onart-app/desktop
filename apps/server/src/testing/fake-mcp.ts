/**
 * A fake MCP server machine for the studio's tests and the test world: core's fake launcher and probe
 * (`makeFakeMcp`) over core's fake process table (`makeFakeProcessInfo`), which agree with each other. Nothing is spawned, no
 * port is bound, and the port is whatever the settings gave the runtime. Closing a process's stdin ends it (the real child's
 * watchdog), unless the test says it ignores stdin; a verified kill ends it too.
 */
import { makeFakeMcp, makeFakeProcessInfo } from '@onart/core/testing';

import type { FakeMcpRun, FakeMcpStep } from '@onart/core/testing';
import type { McpLauncher, PortProbe, ProcessFacts, ProcessInfo } from '@onart/core';

/** What a test varies about the fake machine. */
export interface FakeMcpOptions {
  /** Answers per start, in order; once used up, every start listens. */
  script?: FakeMcpStep[];
  /** Whether a closed stdin ends the process; default true. `false` forces the verified kill. */
  exitOnStdinClose?: boolean;
}

/** The fake machine and the levers a test pulls. */
export interface FakeMcpHost {
  readonly launcher: McpLauncher;
  readonly probe: PortProbe;
  readonly info: ProcessInfo;
  /** Every process started, in order. */
  readonly runs: FakeMcpRun[];
  /** The PIDs the process table ended with a verified kill, in order. */
  readonly terminated: number[];
  /** Puts a process that is not ours (or a leftover) in the table, listening on `port` when given. */
  add(facts: ProcessFacts, port?: number): void;
  /** Removes a process and the ports it held. */
  remove(pid: number): void;
}

/** Builds the fake machine. */
export const makeFakeMcpHost = (options: FakeMcpOptions = {}): FakeMcpHost => {
  const table = makeFakeProcessInfo();
  const mcp = makeFakeMcp({
    table,
    ...(options.script === undefined ? {} : { script: options.script }),
    ...(options.exitOnStdinClose === undefined
      ? {}
      : { exitOnStdinClose: options.exitOnStdinClose }),
  });
  return {
    launcher: mcp.launcher,
    probe: mcp.probe,
    info: table,
    runs: mcp.runs,
    terminated: table.terminated,
    add: (facts, port) => {
      table.add(facts, port);
    },
    remove: (pid) => {
      table.remove(pid);
    },
  };
};
