import { join } from 'node:path';

import {
  makeEngineRecordFile,
  makeLlmRecordFile,
  makeMcpRecordFile,
  makeProcessMemory,
  makeShellRecordFile,
  systemClock,
  systemTimers,
} from '@onart/infra';

import type { StudioConfig } from './config.ts';
import type { OwnRoot } from '@onart/core';
import type { ProcessMemoryReader } from '@onart/infra';
import type { Logger } from 'pino';

/**
 * The studio's process table: core's `ProcessMemory` plus the end of its reader, which the server stops at shutdown. `createApp`
 * has **none** by default (every read is `null`, so the RAM's «ours» is the models' share and a test starts no PowerShell);
 * `main.ts` brings the real one ({@link productionProcesses}). A factory, so the reader's warning goes to the studio's log.
 */
export type StudioProcesses = (log: Logger) => ProcessMemoryReader;

/** The table of a studio that has none wired. */
export const noProcesses: StudioProcesses = () => ({ read: () => null, stop: () => undefined });

/**
 * The roots of the studio's own processes, read from `<dataDir>/run` with each sample: the server itself (this process, no
 * start to match), the engine's launcher and interpreter, the llama-server, the MCP server and the shell. A record that is
 * missing, cleared or broken names nobody; a recorded process counts only while it is the very process (its start matches).
 */
export const studioRootsOf = (
  dataDir: string,
  serverPid: number = process.pid,
): (() => Promise<OwnRoot[]>) => {
  const run = join(dataDir, 'run');
  const engine = makeEngineRecordFile(join(run, 'engine.json'));
  const llm = makeLlmRecordFile(join(run, 'llm.json'));
  const mcp = makeMcpRecordFile(join(run, 'mcp.json'));
  const shell = makeShellRecordFile(join(run, 'shell.json'));
  return async () => {
    const [engineRecord, llmRecord, mcpRecord, shellRecord] = await Promise.all([
      engine.read(),
      llm.read(),
      mcp.read(),
      shell.read(),
    ]);
    const engineFacts =
      engineRecord === undefined ? [] : [engineRecord.launcher, engineRecord.interpreter];
    return [
      { pid: serverPid, startedAt: null },
      ...engineFacts.map(({ pid, startedAt }) => ({ pid, startedAt })),
      ...[llmRecord, mcpRecord, shellRecord].flatMap((record) =>
        record === undefined ? [] : [{ pid: record.pid, startedAt: record.facts.startedAt }],
      ),
    ];
  };
};

/**
 * The real process table for the studio `main.ts` starts: the reader of `infra`, its roots from the run records, its compiler's
 * files under `<dataDir>/cache/process-reader` (nothing on C:).
 */
export const productionProcesses =
  (config: Pick<StudioConfig, 'dataDir'>): StudioProcesses =>
  (log) =>
    makeProcessMemory({
      roots: studioRootsOf(config.dataDir),
      clock: systemClock,
      timers: systemTimers,
      tempDir: join(config.dataDir, 'cache', 'process-reader'),
      warn: (message) => {
        log.warn({ module: 'memory' }, message);
      },
    });
