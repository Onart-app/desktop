import { AppError, helperIdOf, parseHelperId } from '@onart/contracts';

import { entryFiles } from '../domain/files.ts';

import type { HelperEntry } from '../domain/entry.ts';
import type { HelperOriginStore } from './ports.ts';
import type { PartFiles } from '../../models/index.ts';
import type { DownloadLeftover, HelperId, HelperRow } from '@onart/contracts';

/** The leftover of one helper file, as `models.endedDownloads` lists it. */
export type HelperLeftover = Extract<DownloadLeftover, { catalog: 'helpers' }>;

/** What {@link makeHelperLeftovers} reads. */
export interface HelperLeftoversDeps {
  /** The catalog as the cache holds it (no network): a row with no reason and a fetch is one the studio downloads, to its place. */
  readonly catalog: {
    snapshot(options: { cached: true }): Promise<{
      readonly rows: readonly Pick<HelperRow, 'id' | 'reason'>[];
      readonly entries: ReadonlyMap<HelperId, HelperEntry>;
    }>;
  };
  /** The origins of the files the studio downloaded: a file with one is the studio's, whatever the lists say now. */
  readonly origins: Pick<HelperOriginStore, 'all'>;
  readonly parts: PartFiles;
  /** The studio's own download root, now: the first writable model root; `undefined` when none is writable. */
  readonly root: () => string | undefined;
}

/** The `.part` leftovers of the helper models' downloads. */
export interface HelperLeftovers {
  /** The `.part` files with bytes in them of the files the studio can prove its own, whatever is running now (the caller leaves out what is queued or failed). */
  list(): Promise<HelperLeftover[]>;
  /**
   * Deletes the `.part` of one helper file and answers the bytes it held. `beforeRemove` runs right before the delete, after the size is
   * read, and throws to refuse: a download queued in that gap keeps its `.part`.
   * @throws {AppError} `NOT_FOUND` when the file is none the studio can prove its own or has no leftover.
   */
  remove(id: HelperId, beforeRemove?: () => void): Promise<number>;
}

/** Where one file is saved below the download root: its folder (with the folders of its own path) and its name. */
interface Place {
  readonly folder: string;
  readonly name: string;
}

/** A row of the helper catalog the studio can prove its own, and where the `.part` of each of its files lies below the download root. */
interface Candidate {
  readonly id: HelperId;
  readonly file: string;
  readonly places: readonly Place[];
}

const noLeftover = (id: string): AppError =>
  new AppError('NOT_FOUND', 'There is no leftover download of this file', {
    details: { reason: 'no-leftover', catalog: 'helpers', id },
  });

/** Where the file `file` is saved, below the download root: `folder` and the folders of the file's own path. */
const placeOf = (folder: string, file: string): Place => {
  const parts = file.split('/');
  const name = parts.pop() ?? '';
  return { folder: [folder, ...parts].join('/'), name };
};

/**
 * The rows whose `.part` the studio proves its own, by the rule the model files' leftovers follow: the places a download of the studio's
 * would write. A row is one of these when a catalog row the studio can download (a fetch, no reason) names it (each of its files, a
 * companion's too), or an origin names it (kind, folder and path, letter case folded), so a first failure leaves a `.part` that is listed
 * and can be deleted. A `.part` under a name nothing of ours downloads is never one of these.
 */
const candidatesOf = async (deps: HelperLeftoversDeps): Promise<Map<string, Candidate>> => {
  const found = new Map<string, Candidate>();
  const { rows, entries } = await deps.catalog.snapshot({ cached: true });
  const named: { kind: HelperEntry['kind']; file: string; places: readonly Place[] }[] = [
    ...rows.flatMap((row) => {
      const entry = entries.get(row.id);
      return entry?.fetch === undefined || row.reason !== undefined
        ? []
        : [
            {
              kind: entry.kind,
              file: entry.file,
              places: entryFiles(entry).map((one) => placeOf(one.folder, one.file)),
            },
          ];
    }),
    ...deps.origins.all().map((origin) => ({
      kind: origin.kind,
      file: origin.file,
      places: [placeOf(origin.folder, origin.file)],
    })),
  ];
  for (const { kind, file, places } of named) {
    const key = `${kind}:${file}`.toLowerCase();
    if (!found.has(key)) {
      found.set(key, { id: helperIdOf(kind, file), file, places });
    }
  }
  return found;
};

/** The size of the `.part` of each place of `own` that has one, below `root`. */
const sizesOf = async (
  deps: HelperLeftoversDeps,
  root: string,
  own: Candidate,
): Promise<{ place: Place; size: number }[]> => {
  const sizes = await Promise.all(
    own.places.map(async (place) => ({
      place,
      size: await deps.parts.size(root, place.folder, place.name),
    })),
  );
  return sizes.flatMap(({ place, size }) =>
    size === undefined || size === 0 ? [] : [{ place, size }],
  );
};

/**
 * The `.part` leftovers of the helper models: a cancelled or failed download keeps its `.part` so a later one resumes it. Only the
 * studio's own files are listed or deleted (see {@link candidatesOf}); the place comes from the kind's folder and the file, never from the caller's path.
 */
export const makeHelperLeftovers = (deps: HelperLeftoversDeps): HelperLeftovers => ({
  list: async () => {
    const root = deps.root();
    if (root === undefined) {
      return [];
    }
    const found = await Promise.all(
      [...(await candidatesOf(deps)).values()].map(async (own) => {
        const held = await sizesOf(deps, root, own);
        return held.length === 0
          ? []
          : [
              {
                catalog: 'helpers' as const,
                id: own.id,
                name: own.file,
                received: held.reduce((sum, { size }) => sum + size, 0),
              },
            ];
      }),
    );
    return found.flat();
  },
  remove: async (id, beforeRemove) => {
    const { kind, file } = parseHelperId(id);
    const root = deps.root();
    const own = (await candidatesOf(deps)).get(`${kind}:${file}`.toLowerCase());
    const held = root === undefined || own === undefined ? [] : await sizesOf(deps, root, own);
    if (root === undefined || held.length === 0) {
      throw noLeftover(id);
    }
    beforeRemove?.();
    let removed = 0;
    for (const { place, size } of held) {
      if (await deps.parts.remove(root, place.folder, place.name)) {
        removed += size;
      }
    }
    if (removed === 0) {
      throw noLeftover(id); // gone between the look and the delete
    }
    return removed;
  },
});
