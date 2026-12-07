import type { Clock } from '../../system/index.ts';
import type { LlmTarget } from './llm-target.ts';
import type { LlmLoadCache } from './ports.ts';

// The load memory of a model file, written when a start reaches `ready`: how long the load took and the
// VRAM the model took. It lives per file, not in the process record (`llm.json` is cleared at every stop), so a later load
// of that file can be sized from it. A separate module so the supervisor stays within the file-size rule.

/** What {@link writeReadyRecord} reads and writes. */
export interface ReadyRecordDeps {
  readonly loads: LlmLoadCache;
  readonly clock: Clock;
  /** The free VRAM now, MB, or `undefined` without a reading. A failed reading is no reading. */
  readonly freeMb?: () => Promise<number | undefined>;
  readonly onError?: (error: unknown) => void;
}

/** The start that reached `ready`: its target (the installed id and the device), when it started and the free VRAM before its spawn. */
export interface ReadyStart {
  readonly target: LlmTarget;
  readonly startedAt: Date;
  readonly freeBefore: number | undefined;
}

/**
 * Drops the load memory of the models no longer on disk: `files` lists the model files now (their installed ids), and the
 * memory ends with its file.
 */
export const dropGoneLoads = async (
  loads: LlmLoadCache,
  files: () => Promise<readonly { readonly id: string }[]>,
): Promise<void> => {
  const table = await loads.load();
  const onDisk = new Set((await files()).map((file) => file.id));
  const kept = Object.entries(table).filter(([id]) => onDisk.has(id));
  if (kept.length < Object.keys(table).length) {
    await loads.save(Object.fromEntries(kept));
  }
};

/**
 * Writes the file's load memory: `loadMs` and, for a GPU model, `deltaMb` (the free VRAM before the spawn less the free VRAM
 * now; no reading, no delta). A failed write is reported, never thrown: the model is ready either way.
 */
export const writeReadyRecord = async (deps: ReadyRecordDeps, ready: ReadyStart): Promise<void> => {
  const after =
    ready.target.device === 'gpu' ? await deps.freeMb?.().catch(() => undefined) : undefined;
  const deltaMb =
    ready.freeBefore === undefined || after === undefined
      ? undefined
      : Math.max(0, ready.freeBefore - after);
  const loadMs = deps.clock.now().getTime() - ready.startedAt.getTime();
  try {
    const table = { ...(await deps.loads.load()) };
    table[ready.target.id] = { loadMs, ...(deltaMb === undefined ? {} : { deltaMb }) };
    await deps.loads.save(table);
  } catch (error) {
    deps.onError?.(error);
  }
};
