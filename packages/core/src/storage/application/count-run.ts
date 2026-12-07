import { STORAGE_KINDS } from '@onart/contracts';

import { isInsideFolder } from '../../processes/index.ts';
import { folderKey, placeKey } from '../domain/usage.ts';
import { trashedFrames, trashRows } from './trashed-frames.ts';

import type { Figure, PlaceSpec } from '../domain/usage.ts';
import type { DiskWalker, ModelFileList, ModelFileRow, PlaceList } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { FrameRepository } from '../../frames/index.ts';
import type { Clock } from '../../system/index.ts';
import type { StorageKind } from '@onart/contracts';

/** How long the walk of one folder may take before its figure is cut and marked «counting»: a folder that does not answer holds nothing else up. */
export const STORAGE_WALK_BUDGET_MS = 30_000;

/** What one round of counting reads and tells. */
export interface CountDeps {
  readonly walker: DiskWalker;
  readonly places: PlaceList;
  /** The catalogs' model files, read after the places in the same round; absent: no model rows. */
  readonly files?: ModelFileList | undefined;
  readonly frames: Pick<FrameRepository, 'list'>;
  readonly clock: Clock;
  readonly bus: Pick<EventBus, 'publish'>;
  readonly onError: (error: unknown) => void;
}

/** What a count keeps between rounds: the figures by place, and the signal that stops the walks. */
export interface CountState {
  readonly figures: Map<string, Figure>;
  readonly stopping: AbortController;
  /** The catalogs' model files as the last round read them; absent before the first read (the rows keep these until the next). */
  files?: readonly ModelFileRow[];
}

/** A place not walked yet: no figure, counting. */
const FRESH = {
  bytes: null,
  files: null,
  state: 'counting',
  measuredAt: undefined,
  items: undefined,
} as const satisfies Omit<Figure, 'spec'>;

/**
 * The places of one listing, once each: a folder named twice (by two kinds, or by two projects) is counted for the first that names
 * it, so no byte is added twice.
 */
const distinct = (listed: readonly PlaceSpec[]): PlaceSpec[] => {
  const seen = new Set<string>();
  return listed.filter((spec) => {
    const key = folderKey(spec.path);
    const fresh = !seen.has(key);
    seen.add(key);
    return fresh;
  });
};

/**
 * Takes the listing of the kinds in scope in: a place gone from it is dropped, a new one starts uncounted, a kept one keeps its
 * figure and time. The places of the other kinds stay as they are.
 */
const adopt = (
  figures: Map<string, Figure>,
  listed: readonly PlaceSpec[],
  inScope: (kind: StorageKind) => boolean,
): void => {
  const keys = new Set(listed.map((spec) => placeKey(spec.kind, spec.path)));
  for (const [key, figure] of figures) {
    if (inScope(figure.spec.kind) && !keys.has(key)) {
      figures.delete(key);
    }
  }
  for (const spec of listed) {
    const key = placeKey(spec.kind, spec.path);
    const kept = figures.get(key) ?? FRESH;
    // a trash's rows are counted from the index at the end of a round: until then it keeps the last ones
    figures.set(key, { ...kept, spec, items: spec.items ?? kept.items });
  }
};

/** The folders inside `spec`'s that another place counts: its walk leaves them out. */
const skipOf = (spec: PlaceSpec, all: readonly PlaceSpec[]): string[] =>
  all.filter((other) => isInsideFolder(other.path, spec.path)).map((other) => other.path);

/** Walks one place; a failure that is not the stop leaves its figure as it was. */
const measure = async (
  deps: CountDeps,
  state: CountState,
  spec: PlaceSpec,
  skip: readonly string[],
): Promise<void> => {
  const key = placeKey(spec.kind, spec.path);
  try {
    const result = await deps.walker.walk(spec.path, {
      signal: state.stopping.signal,
      budgetMs: STORAGE_WALK_BUDGET_MS,
      skip,
    });
    const measuredAt = deps.clock.now().getTime();
    const figure = state.figures.get(key);
    if (figure === undefined) {
      return;
    }
    state.figures.set(
      key,
      result === undefined
        ? { ...figure, bytes: null, files: null, state: 'missing', measuredAt }
        : {
            ...figure,
            bytes: result.bytes,
            files: result.files,
            state: result.complete ? 'counted' : 'counting',
            measuredAt,
          },
    );
  } catch (error) {
    if (!state.stopping.signal.aborted) {
      deps.onError(error);
    }
  }
};

/** What each trash folder holds as rows (how many trashed frames, how old the oldest), from the index. */
const countTrashRows = (deps: CountDeps, figures: Map<string, Figure>): void => {
  const trash = [...figures].filter(([, figure]) => figure.spec.kind === 'trash');
  const rows = trashRows(
    trash.map(([, figure]) => figure.spec.path),
    trashedFrames(deps.frames),
  );
  for (const [key, figure] of trash) {
    const held = rows.get(figure.spec.path);
    figures.set(key, { ...figure, items: held?.items ?? 0, oldestAt: held?.oldestAt });
  }
};

/** The kinds whose rows come from the catalogs' files. */
const MODEL_KINDS: readonly StorageKind[] = ['diffusion', 'lora', 'llm', 'helper'];

/** Reads the catalogs' model files; a read that fails leaves the last ones (the rows keep their figures). */
const readFiles = async (deps: CountDeps, state: CountState): Promise<void> => {
  if (deps.files === undefined) {
    return;
  }
  try {
    state.files = await deps.files();
  } catch (error) {
    if (!state.stopping.signal.aborted) {
      deps.onError(error);
    }
  }
};

/**
 * One round: lists the places, counts those of `kinds` (all when absent) one folder at a time, then reads the catalogs' model files
 * when a model kind is in scope, reads the trashes' rows and tells `storage.changed`. It stops between two folders when the studio stops.
 */
export const runCount = async (
  deps: CountDeps,
  state: CountState,
  kinds: readonly StorageKind[] | undefined,
): Promise<void> => {
  const inScope = (kind: StorageKind): boolean => kinds === undefined || kinds.includes(kind);
  const all = distinct(await deps.places());
  const listed = all.filter((spec) => inScope(spec.kind));
  adopt(state.figures, listed, inScope);
  for (const spec of listed) {
    if (state.stopping.signal.aborted) {
      return;
    }
    await measure(deps, state, spec, skipOf(spec, all));
  }
  if (MODEL_KINDS.some(inScope) && !state.stopping.signal.aborted) {
    await readFiles(deps, state);
  }
  if (inScope('trash')) {
    countTrashRows(deps, state.figures);
  }
  deps.bus.publish({ type: 'storage.changed', data: { kinds: [...(kinds ?? STORAGE_KINDS)] } });
};
