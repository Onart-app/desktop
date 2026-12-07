import { isSameProcess } from '@onart/contracts';

import type { RecordStore } from './ports.ts';
import type { ProcessIdentity } from '@onart/contracts';
import type { EngineRecordStore, LlmRecordStore, McpRecordStore, ProcessInfo } from '@onart/core';

/** What the launcher's `reap` works with: the process table and every record of a process the studio started. */
export interface ReapDeps {
  readonly processes: ProcessInfo;
  /** `run/studio.pid`: the backend. */
  readonly records: RecordStore;
  /** `run/llm.json`: the assistant's llama-server. */
  readonly llm?: Pick<LlmRecordStore, 'read' | 'clear'> | undefined;
  /** `run/engine.json`: ComfyUI's launcher and its interpreter. */
  readonly engine?: Pick<EngineRecordStore, 'read' | 'clear'> | undefined;
  /** `run/mcp.json`: the agent server. */
  readonly mcp?: Pick<McpRecordStore, 'read' | 'clear'> | undefined;
}

/** What `reap` did: the records whose process it ended, and those it could not end (their records stay, for the next try). */
export interface ReapResult {
  readonly state: 'reaped';
  readonly ended: readonly string[];
  readonly failed: readonly string[];
}

/** Ends the process `recorded` names, only while it still is that process (the kill checks the facts again); true when it ended one. */
const endRecorded = async (processes: ProcessInfo, recorded: ProcessIdentity): Promise<boolean> => {
  const found = await processes.describe(recorded.pid);
  if (found === undefined || !isSameProcess(found, recorded)) return false;
  return (await processes.terminate(found)) === 'terminated';
};

/**
 * Ends every process of the studio's records that still runs, by the facts the records hold: never by name, never a PID
 * another program has now. Each record is cleared once its process is gone; a kill that fails keeps its record. Never throws: it
 * runs when a stop already failed, and the shell looks at the records again after it.
 */
export const reap = async (deps: ReapDeps): Promise<ReapResult> => {
  const ended: string[] = [];
  const failed: string[] = [];
  /** Ends each of `processes` and then clears its record; the record's name goes to `ended` or `failed`. */
  const settle = async (
    name: string,
    processes: readonly ProcessIdentity[],
    clear: () => Promise<void>,
  ): Promise<void> => {
    try {
      const results = await Promise.all(processes.map((one) => endRecorded(deps.processes, one)));
      if (results.includes(true)) ended.push(name);
      await clear();
    } catch {
      failed.push(name); // the record stays: the studio's next start reaps by it too
    }
  };
  const studio = await deps.records.read().catch(() => undefined);
  if (studio !== undefined) await settle('studio', [studio], () => deps.records.remove());
  const engine = await deps.engine?.read();
  if (engine !== undefined) {
    await settle(
      'engine',
      [engine.launcher, engine.interpreter],
      () => deps.engine?.clear() ?? Promise.resolve(),
    );
  }
  const llm = await deps.llm?.read();
  if (llm !== undefined)
    await settle('assistant', [llm.facts], () => deps.llm?.clear() ?? Promise.resolve());
  const mcp = await deps.mcp?.read();
  if (mcp !== undefined)
    await settle('agent-server', [mcp.facts], () => deps.mcp?.clear() ?? Promise.resolve());
  return { state: 'reaped', ended, failed };
};
