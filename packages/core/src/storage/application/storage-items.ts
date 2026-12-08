import { isInsideFolder } from '../../processes/index.ts';
import { toPlace } from '../domain/usage.ts';

import type { BuildState, Figure } from '../domain/usage.ts';
import type { ModelFileRow } from './ports.ts';
import type { StorageItem, StorageKind, StorageLock, StoragePlace } from '@onart/contracts';

/** A place with its figure's bytes: the unit the rows are cut from. */
interface Measured {
  readonly figure: Figure;
  readonly place: StoragePlace;
  readonly bytes: number;
}

/** The kinds whose rows are the catalogs' files. */
const MODEL_KINDS: ReadonlySet<StorageKind> = new Set(['diffusion', 'lora', 'llm', 'helper']);

/** Why an engine folder that may not be freed has no tick. */
const BUILD_LOCK: Readonly<Record<Exclude<BuildState, 'free'>, StorageLock>> = {
  'in-use': 'in-use',
  updating: 'updating',
  foreign: 'no-owner',
};

/**
 * The row of a cache: one the studio bounds itself carries `self-cleaning`; one the engine's install keeps (its wheels) names its
 * state like a build: free to remove by its key, or held while an install runs.
 */
const cacheRow = (
  row: Omit<StorageItem, 'free' | 'lock'>,
  state: BuildState | undefined,
  key: string,
): StorageItem => {
  if (state === undefined) {
    return { ...row, lock: 'self-cleaning' };
  }
  return state === 'free'
    ? { ...row, free: { via: 'engine-cache', key } }
    : { ...row, lock: BUILD_LOCK[state] };
};

/** The row of a place as a whole: an engine build, a project, a cache or a trash. */
const wholePlace = ({ figure, place, bytes }: Measured): StorageItem | undefined => {
  const { spec } = figure;
  const row = {
    key: place.key,
    kind: place.kind,
    label: place.label,
    place: place.key,
    folder: place.label,
    drive: place.drive,
    path: place.path,
    bytes,
    owner: place.owner,
    usedBy: [],
  };
  switch (spec.kind) {
    case 'engine': {
      const state = spec.build?.state ?? 'foreign';
      return state === 'free'
        ? { ...row, free: { via: 'engine-build', key: place.key } }
        : { ...row, lock: BUILD_LOCK[state] };
    }
    case 'project':
      return {
        ...row,
        folder: spec.group ?? place.label,
        ...(place.items === undefined ? {} : { items: place.items }),
        ...(spec.projectId === undefined
          ? { lock: 'no-owner' }
          : { free: { via: 'project', projectId: spec.projectId } }),
      };
    case 'cache':
      return cacheRow(row, spec.build?.state, place.key);
    case 'trash':
      return { ...row, lock: 'trash' };
    default:
      return undefined;
  }
};

/**
 * The rows of one model place: each catalog file in it that has a delete, and the rest of the place's bytes as one `no-owner` row
 * (files no catalog names), when the files do not account for all of them.
 */
const modelRows = ({ place, bytes }: Measured, files: readonly ModelFileRow[]): StorageItem[] => {
  const rows = files.flatMap((file): StorageItem[] =>
    file.free === undefined
      ? []
      : [
          {
            key: file.key,
            kind: place.kind,
            label: file.label,
            place: place.key,
            folder: place.label,
            drive: place.drive,
            path: file.path,
            bytes: file.bytes,
            owner: file.owner,
            usedBy: [...file.usedBy],
            free: file.free,
          },
        ],
  );
  const rest = bytes - rows.reduce((sum, row) => sum + row.bytes, 0);
  return rest > 0
    ? [
        ...rows,
        {
          key: `${place.key}:other`,
          kind: place.kind,
          label: place.label,
          place: place.key,
          folder: place.label,
          drive: place.drive,
          path: place.path,
          bytes: rest,
          owner: place.owner,
          usedBy: [],
          lock: 'no-owner',
        },
      ]
    : rows;
};

/**
 * Every row of «Що займає місце» from the counted places and the catalogs' files: an engine build, a project, a cache and a trash each
 * a row of its own; a model place the files of the catalogs in it (a file in a read-only root is never one) and the rest of its bytes.
 * A place with no figure, and every place in a read-only root, is no row. `files` absent (the catalogs not read yet) gives no model rows,
 * so a model folder is never shown as all «no owner» for want of the list. Pure: it reads nothing.
 */
export const itemsOf = (
  figures: Iterable<Figure>,
  files: readonly ModelFileRow[] | undefined,
): StorageItem[] => {
  const measured = [...figures].flatMap((figure): Measured[] =>
    figure.bytes === null || figure.spec.readOnly
      ? []
      : [{ figure, place: toPlace(figure), bytes: figure.bytes }],
  );
  return measured.flatMap((one) => {
    if (!MODEL_KINDS.has(one.figure.spec.kind)) {
      return wholePlace(one) ?? [];
    }
    return files === undefined
      ? []
      : modelRows(
          one,
          files.filter((file) => !file.readOnly && isInsideFolder(file.path, one.figure.spec.path)),
        );
  });
};
