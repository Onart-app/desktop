import { AppError, sameFolder } from '@onart/contracts';

import { ensureRoom, refusedFolder } from '../../projects/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { endsOf, itemsOf, leftFolder, refuseNested } from './folder-files.ts';

import type { Part } from './folder-files.ts';
import type { FolderRefusal, GalleryFiles } from '../../projects/index.ts';
import type { EngineMove, Ends, FolderFit } from './ports.ts';
import type {
  FolderMoveInput,
  FolderMoveKind,
  FolderMoveStatus,
  FolderRoomRefusal,
} from '@onart/contracts';

/** One row of the table of kinds: what the move of one folder is made of. */
export interface FolderKindRow {
  /** The folder in force, or undefined when the kind has none (no models folder is chosen). */
  readonly folder: () => string | undefined;
  /** Judges the new folder as the kind's folder: why it is refused, or undefined. */
  readonly judge: (folder: string) => FolderRefusal | undefined;
  /** Why the folder must not move now (a job, a helper call, a download or an install uses the kind), or undefined. */
  readonly busy: () => string | undefined;
  /** Why the folder is not this studio's to move (it belongs to another checkout or another program), or undefined: nothing is copied or cleared then. */
  readonly notOwned?: (() => string | undefined) | undefined;
  /** Holds what uses the folder (the queue, the engines) from the claim to the end; answers the release. */
  readonly hold: () => Promise<() => void>;
  /** Makes `folder` the one in force, live (the settings' write and the swap of what stands on it). */
  readonly switchTo: (folder: string) => Promise<void>;
  /** Present for the engine, which is rebuilt at the target and cleared by its list; absent: the files are copied and checked. */
  readonly engine?: EngineMove | undefined;
  /**
   * The folder of another copy of Onart that uses `from` too (its record lists that copy), or undefined: such a folder is never
   * moved, for the clear would take what the other copy still reads.
   */
  readonly sharedWith?: ((from: string) => Promise<string | undefined>) | undefined;
}

/**
 * The row of the Onart folder, which holds the models folder and the engine's: a move of it is the move of the two, each to the place
 * it has below the new folder.
 */
export interface FolderRootRow {
  /** The Onart folder in force, or undefined when the models and the engines stand in no common folder. */
  readonly folder: () => string | undefined;
  /**
   * Where the models folder and the engine's stand when the Onart folder is `from` and when it is `to` (each below the folder in the
   * place it has now); undefined when they lie in no folder that is `from`'s.
   */
  readonly ends: (from: string, to: string) => { models: Ends; engine: Ends } | undefined;
  /**
   * Makes the two places the ones in force in one write, live: a stop or a crash finds both in the old folder or both in the new
   * one, never one in each.
   */
  readonly switchTo: (places: { models: string; engine: string }) => Promise<void>;
}

/** The kinds the table holds rows for; the gallery's row is the gallery move itself. */
export type OwnKind = Exclude<FolderMoveKind, 'gallery' | 'root'>;

/** What a move of the table carries: one of its rows, or the Onart folder, which is both. */
export type MovedKind = OwnKind | 'root';

/** What the legs of a move are read from. */
export interface LegDeps {
  readonly rows: Readonly<Record<OwnKind, FolderKindRow>>;
  readonly root?: FolderRootRow | undefined;
  readonly files: GalleryFiles;
}

/** A move that has begun: its status while it runs. */
export type Moving = Extract<FolderMoveStatus, { state: 'moving' }>;

/** One row of the table with the two ends its folder moves between: a move is one leg, or two for the Onart folder (models, then engine). */
export interface Leg {
  readonly kind: OwnKind;
  readonly row: FolderKindRow;
  readonly ends: Ends;
}

/** What one leg of the plan carries: the folders of files it copies (each with what it was scanned as) and whether its engine is rebuilt. */
export interface Step {
  readonly leg: Leg;
  readonly parts: readonly Part[];
  /** The engine is rebuilt at the target: the old home holds one. */
  readonly rebuild: boolean;
}

/** The checked plan of one accepted move: what each leg copies, and the first progress. */
export interface Plan {
  readonly steps: readonly Step[];
  readonly first: Moving;
}

/** Whether the folder a move leaves holds an engine of ours, which the move rebuilds at the target; always false for a kind of plain files. */
const holdsEngine = async (row: FolderKindRow, from: string): Promise<boolean> =>
  (await row.engine?.holds(from)) === true;

/**
 * Whether the folders a move leaves hold nothing of ours to carry: no file to copy (a folder that is missing counts as empty) and
 * no engine to rebuild. Such a move is refused as `nothing-to-move`, so the new folder is used at once.
 */
export const holdsNothing = async (
  files: GalleryFiles,
  legs: readonly Leg[],
  signal: AbortSignal,
): Promise<boolean> => {
  for (const { row, ends } of legs) {
    if (await holdsEngine(row, ends.from)) {
      return false;
    }
    for (const part of endsOf(row.engine, ends)) {
      if ((await files.scan(part.from, signal)).length > 0) {
        return false;
      }
    }
  }
  return true;
};

/** The folder in force of a moved kind: the row's own, or the Onart folder's. */
export const inForceOf = (deps: LegDeps, kind: MovedKind): string | undefined =>
  kind === 'root' ? deps.root?.folder() : deps.rows[kind].folder();

/** The legs of a move of `kind` between `ends`: its row, or the models' then the engine's; undefined for an Onart folder that holds neither. */
export const legsOf = (deps: LegDeps, kind: MovedKind, ends: Ends): Leg[] | undefined => {
  if (kind !== 'root') {
    return [{ kind, row: deps.rows[kind], ends }];
  }
  const parts = deps.root?.ends(ends.from, ends.to);
  return parts === undefined
    ? undefined
    : [
        { kind: 'models', row: deps.rows.models, ends: parts.models },
        { kind: 'engine', row: deps.rows.engine, ends: parts.engine },
      ];
};

/**
 * The synchronous checks of a start: the rows, the folder they leave, the refusals.
 * @throws {AppError} `INVALID_INPUT` (a refused folder, none in force, the same folder, a nested one), `CONFLICT` (`not-owned`, `busy`)
 */
export const claim = (deps: LegDeps, kind: MovedKind, input: FolderMoveInput) => {
  const from = leftFolder(kind, inForceOf(deps, kind), input.from);
  const ends = { from, to: input.to };
  const legs = legsOf(deps, kind, ends);
  if (legs === undefined) {
    throw new AppError('INVALID_INPUT', `There is no ${kind} folder in force to move`, {
      details: { key: 'from', reason: 'none' },
    });
  }
  for (const leg of legs) {
    const refusal = leg.row.judge(leg.ends.to);
    if (refusal !== undefined) {
      throw refusedFolder(refusal, 'to');
    }
  }
  if (sameFolder(from, input.to)) {
    throw new AppError('INVALID_INPUT', 'The new folder is the folder in force', {
      details: { key: 'to', reason: 'same' },
    });
  }
  refuseNested(kind, from, input.to);
  for (const { row } of legs) {
    const foreign = row.notOwned?.();
    if (foreign !== undefined) {
      throw conflictRefusal('not-owned', foreign);
    }
  }
  for (const { row } of legs) {
    const busy = row.busy();
    if (busy !== undefined) {
      throw conflictRefusal('busy', busy);
    }
  }
  return { legs, ends };
};

/** Holds what uses each leg's folder, in order; answers the one release of them all, which lets go in the opposite order. */
export const holdAll = async (legs: readonly Leg[]): Promise<() => void> => {
  const releases: (() => void)[] = [];
  const releaseAll = (): void => {
    for (const release of releases.splice(0).reverse()) {
      release();
    }
  };
  try {
    for (const leg of legs) {
      releases.push(await leg.row.hold());
    }
  } catch (error) {
    releaseAll();
    throw error;
  }
  return releaseAll;
};

/**
 * Makes the new folder the one in force: a row's own, or the Onart folder's two places in its one write, so a move never leaves the
 * models in one folder and the engine in another.
 */
export const switchAll = async (deps: LegDeps, legs: readonly Leg[]): Promise<void> => {
  const [first, second] = legs;
  if (first === undefined) {
    return;
  }
  if (second === undefined || deps.root === undefined) {
    await first.row.switchTo(first.ends.to);
    return;
  }
  await deps.root.switchTo({ models: first.ends.to, engine: second.ends.to });
};

/**
 * Refuses a move of a folder another copy of Onart uses too, before anything is held or copied.
 * @throws {AppError} `CONFLICT` (`shared`, `details.by` the other copy's folder)
 */
export const refuseShared = async (legs: readonly Leg[]): Promise<void> => {
  for (const { kind, row, ends } of legs) {
    const by = await row.sharedWith?.(ends.from);
    if (by !== undefined) {
      throw conflictRefusal(
        'shared',
        `The ${kind} folder is used by another copy of Onart (${by})`,
        {
          by,
        },
      );
    }
  }
};

/** The checks before any byte is copied: what each leg copies and the room for all; the engine's need is its estimate. */
export const prepare = async (
  files: GalleryFiles,
  signal: AbortSignal,
  legs: readonly Leg[],
  start: Moving,
): Promise<Plan> => {
  const steps: Step[] = [];
  let need = 0;
  for (const leg of legs) {
    const parts: Part[] = [];
    for (const partEnds of endsOf(leg.row.engine, leg.ends)) {
      parts.push({ ends: partEnds, ...(await itemsOf(files, partEnds, signal)) });
    }
    const rebuild = await holdsEngine(leg.row, leg.ends.from);
    const absent = parts
      .flatMap((part) => part.items)
      .reduce((sum, item) => sum + (item.absent ? item.entry.size : 0), 0);
    need += absent + (rebuild ? ((await leg.row.engine?.estimate(leg.ends.from)) ?? 0) : 0);
    steps.push({ leg, parts, rebuild });
  }
  const items = steps.flatMap((step) => step.parts.flatMap((part) => part.items));
  const bytes = items.reduce((sum, item) => sum + item.entry.size, 0);
  await ensureRoom(files, { to: start.to, need, what: 'the folder' });
  const rebuilds = steps.some((step) => step.rebuild);
  const first: Moving = {
    ...start,
    phase: rebuilds ? 'rebuilding' : 'copying',
    files: items.length,
    bytes: rebuilds ? need : bytes,
  };
  return { steps, first };
};

/**
 * Why the Onart folder `to` cannot take the models and the engines, whatever its room: the folder rules of each row at the place it
 * would have there (the models' first), then what `fit` says of the folder itself; undefined when it can. With the models and the
 * engines in no common folder the rows' places are unknown, and only `fit` speaks.
 */
export const refusalOfRoot = async (
  deps: LegDeps & { readonly fit?: FolderFit | undefined },
  to: string,
): Promise<FolderRoomRefusal | undefined> => {
  const from = deps.root?.folder();
  const places = from === undefined ? undefined : deps.root?.ends(from, to);
  const rule =
    places === undefined
      ? undefined
      : (deps.rows.models.judge(places.models.to) ?? deps.rows.engine.judge(places.engine.to));
  if (rule !== undefined) {
    return {
      kind: 'rule',
      reason: rule.reason,
      ...(rule.what === undefined ? {} : { what: rule.what }),
    };
  }
  return deps.fit?.(to);
};

/** What the engine adds to the Onart folder's weight: nothing while its home holds no engine of ours, else its own weight. */
const engineShare = async (deps: LegDeps): Promise<number | null> => {
  const { engine, folder } = deps.rows.engine;
  const from = folder();
  return from !== undefined && engine !== undefined && !(await engine.holds(from))
    ? 0
    : weightOf(deps, 'engine');
};

/** The weight a move of `kind` would copy; null when it cannot be told (for the Onart folder: when either of its two cannot). */
export const weightOf = async (deps: LegDeps, kind: MovedKind): Promise<number | null> => {
  if (kind === 'root') {
    const [models, engine] = await Promise.all([weightOf(deps, 'models'), engineShare(deps)]);
    return models === null || engine === null ? null : models + engine;
  }
  const row = deps.rows[kind];
  const from = row.folder();
  if (from === undefined) {
    return null;
  }
  if (row.engine !== undefined) {
    return row.engine.estimate(from);
  }
  try {
    return (await deps.files.scan(from)).reduce((sum, entry) => sum + entry.size, 0);
  } catch {
    // an estimate only: the move itself judges the files
    return null;
  }
};
