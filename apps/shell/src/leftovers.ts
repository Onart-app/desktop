/**
 * The one check of «everything of ours has stopped»: the records the studio keeps under `<data>/run` (the backend's `studio.pid`,
 * ComfyUI's `engine.json`, the assistant's `llm.json`, the agent server's `mcp.json`) and the processes they name. A record counts
 * only while the very process it names lives (the same PID, start time and image, `isSameProcess`): a PID another program got since,
 * and a record of a process that is gone, are nothing. The shell's quit reads it after `down`. A look
 * that fails counts as a process that lives, so a stop is never called done on a guess. Never kills anything: that is the launcher's
 * `reap`.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isSameProcess } from '@onart/contracts/light';

import { nodeProcessLook } from './process-look.ts';
import { folderNow, readRunRecord, runRecordFile } from './run-record.ts';

import type { FolderRef } from './run-record.ts';
import type { ProcessFacts, ProcessLook } from './process-look.ts';
import type { Leftover, LeftoverKind, LeftoversPort } from './ports.ts';

/** A process a record names: its PID and the facts that tell it from a later one with the same PID. */
interface Named {
  readonly pid: number;
  readonly facts: ProcessFacts;
}

/** The record files below `<data>/run` that hold processes by their facts, with what each is called. */
const RECORDS: readonly { readonly file: string; readonly kind: LeftoverKind }[] = [
  { file: 'engine.json', kind: 'engine' },
  { file: 'llm.json', kind: 'assistant' },
  { file: 'mcp.json', kind: 'agent-server' },
];

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/** A `{ pid, startedAt, exePath }` object as a named process; undefined when it is anything else. */
const namedOf = (value: unknown): Named | undefined => {
  const { pid, startedAt, exePath } = asRecord(value);
  return typeof pid === 'number' && typeof startedAt === 'string' && typeof exePath === 'string'
    ? { pid, facts: { startedAt, exePath } }
    : undefined;
};

/** The processes one record file names: ComfyUI's launcher and its interpreter, or the one process `facts` of the others. */
const processesIn = (text: string): readonly Named[] => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return []; // a half-written or foreign file names nothing we could end
  }
  const record = asRecord(parsed);
  const direct = [record.launcher, record.interpreter].map(namedOf);
  const single = namedOf({ pid: record.pid, ...asRecord(record.facts) });
  return [...direct, single].filter((named): named is Named => named !== undefined);
};

/** Whether the process still lives as the recorded one; a look that fails says it does. */
const lives = async (named: Named, look: ProcessLook): Promise<boolean> => {
  if (!look.alive(named.pid)) return false;
  try {
    const found = await look.describe(named.pid);
    return (
      found !== undefined &&
      isSameProcess({ pid: named.pid, ...found }, { pid: named.pid, ...named.facts })
    );
  } catch {
    return true;
  }
};

/** What a record file holds, or nothing when it is missing or cannot be read. */
const textOf = (file: string): Promise<string> => readFile(file, 'utf8').catch(() => 'null');

/** What of ours still runs by the records of the data folder `folder` (the one in force now when it is a function). */
export const fileLeftovers = (
  folder: FolderRef,
  look: ProcessLook = nodeProcessLook,
): LeftoversPort => ({
  find: async () => {
    const dataDir = folderNow(folder);
    const run = join(dataDir, 'run');
    const studio = await readRunRecord(runRecordFile(dataDir));
    const named: { readonly kind: LeftoverKind; readonly process: Named }[] = [
      ...(studio.kind === 'record'
        ? [{ kind: 'studio' as const, process: { pid: studio.pid, facts: studio.facts } }]
        : []),
    ];
    for (const { file, kind } of RECORDS) {
      for (const process of processesIn(await textOf(join(run, file))))
        named.push({ kind, process });
    }
    // a record that is there but cannot be read now (locked, say) counts as running, as the run record judges it
    const left: Leftover[] =
      studio.kind === 'unreadable' ? [{ kind: 'studio', pid: undefined }] : [];
    for (const { kind, process } of named) {
      if (await lives(process, look)) left.push({ kind, pid: process.pid });
    }
    return left;
  },
});
