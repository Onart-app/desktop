import {
  AppError,
  HELPER_KINDS_WITHOUT_DEFAULT,
  HelperIdSchema,
  helperIdOf,
} from '@onart/contracts';

import {
  countFacets,
  hiddenCount,
  matchesNarrow,
  matchFilters,
  pageOf,
  plainDoc,
} from '../../hub/index.ts';
import {
  HELPER_KIND_TABLE,
  isOwnFolder,
  kindsSharing,
  pickRefusal,
  SCANNED_KINDS,
} from '../domain/kinds.ts';
import { withFits } from '../domain/decoders.ts';
import { entryFiles, isSeveralFiles } from '../domain/files.ts';
import { arrangeRows, HELPER_FACET_FIELDS, rowText } from '../domain/order.ts';
import { buildRows, kindLocalFiles, mergeEntries, picturesOf } from '../domain/rows.ts';

import type { Clock } from '../../system/index.ts';
import type { FitModel } from '../domain/decoders.ts';
import type { KeySet, ThumbIndex } from '../../hub/index.ts';
import type { HelperEntry, LocalHelperFile } from '../domain/entry.ts';
import type { HelperDisk } from '../../models/index.ts';
import type { HelperFolders, HelperOriginStore } from './ports.ts';
import type { HelperSources } from './list-sources.ts';
import type {
  Facet,
  HelperDetail,
  HelperFacetsQuery,
  HelperId,
  HelperKind,
  HelperList,
  HelperListQuery,
  HelperRow,
  HelperRunner,
  HelpersSettings,
  HubFetchState,
  HubFileState,
} from '@onart/contracts';

/** What the helper catalog is built from. */
export interface HelperCatalogDeps {
  sources: HelperSources;
  /** The studio's own rows, which a clean PC lists with no network: today's models, with the crown on the ones it runs. */
  seed: readonly HelperEntry[];
  folders: HelperFolders;
  /** The studio's picture index: the examples of a row are registered here, so `/hub/images` serves them. */
  thumbs: ThumbIndex;
  origins: Pick<HelperOriginStore, 'all'>;
  /** The row's place on the download chain. */
  queued: (id: HelperId) => Extract<HubFileState, { state: 'queued' | 'downloading' }> | undefined;
  /** The picks of the user, read at each call (a change applies at once). */
  picks: () => HelpersSettings;
  /** The installed image models, each with the decoder its previews need when that is known: what a decoder row says it fits. None: no model is installed. */
  models?: (() => Promise<readonly FitModel[]>) | undefined;
  clock: Clock;
  /** Told when a refresh behind an answer brought newer lists, so the answer can be asked again. */
  onRefreshed?: (() => void) | undefined;
  /** Whether a source's token is stored: a gated Hugging Face repo's row carries `needsKey` until it is, read at each call. */
  keySet?: KeySet | undefined;
  /** Whether the running engine has the node a runner needs, read at each call (absent: every runner is there): a row whose runner it lacks reads `engine-unreadable`. */
  engineRuns?: ((runner: HelperRunner) => boolean) | undefined;
  /** The pause between two refreshes started behind answers; the sources' own retry pause (a minute by default), so a list that failed is read again on the first answer after it. */
  refreshPauseMs?: number | undefined;
}

/** The pause between two refreshes started behind answers: a source that fails answers at once, and a call must not read every cache again for it. */
const REFRESH_PAUSE_MS = 60_000;

/** The rows and the entries behind them, as of one read. */
export interface HelperSnapshot {
  readonly rows: readonly HelperRow[];
  readonly entries: ReadonlyMap<HelperId, HelperEntry>;
  readonly fetch: HubFetchState;
  /** Some list is missing or past its time to live (only a cached read says). */
  readonly stale?: boolean;
}

/**
 * The model a kind runs: the user's pick, which reads as it is (a file that has gone from this PC is a row that is not `present`, or no
 * row at all: never swapped for another), else, with nothing picked, the studio's own model of the kind (the crown) when it is installed,
 * or, for a kind with none (the restorers), the first installed row of the list.
 * A model that is not installed is never the answer unless it is the pick.
 */
export interface HelperPick {
  readonly kind: HelperKind;
  /** The row to run: absent when nothing is picked and the crown is not installed, or the pick names a file no list holds. */
  readonly row: HelperRow | undefined;
  /** The user's pick names this row (false: nothing is picked; the installed crown runs, or for a kind with no crown the first installed row). */
  readonly chosen: boolean;
}

/** The helper catalog's use cases. */
export interface HelperCatalog {
  /**
   * Every row, in no order, with the freshness of the lists behind them. `cached` reads the sources' lists as the cache holds them, with no
   * refresh and no network: what a press reads, so it never waits on a source.
   */
  snapshot(options?: { cached?: boolean }): Promise<HelperSnapshot>;
  /**
   * One page of the rows, from the lists as the cache holds them: the answer never waits on a source. A list that is stale or missing is
   * refreshed behind it (`onRefreshed` tells when it changed), unless the query asks `cached`, which touches no source at all.
   */
  list(query: HelperListQuery): Promise<HelperList>;
  /** The counts of the filter popover, over the same rows and the same rule as `list`. */
  facets(query: HelperFacetsQuery): Promise<Facet[]>;
  /** One row with its source's words, from the cache like `list`. @throws AppError `NOT_FOUND` for an id nothing lists. */
  detail(id: HelperId): Promise<HelperDetail>;
  /** The model `kind` runs now: the pick, else the studio's own model when it is installed, else none (read from the cached lists, never the network). */
  pickOf(kind: HelperKind): Promise<HelperPick>;
  /** Every weight file in the kinds' folders, as the deletion inventory takes it: owned when the studio can prove it downloaded the file (never a read-only root's). */
  disks(): Promise<HelperDisk[]>;
}

/** The pick of a kind in the settings: a file name under the kind's folder. */
const pickedFile = (picks: HelpersSettings, kind: HelperKind): string | undefined =>
  kind === 'preview-decoder' ? undefined : picks[kind];

/**
 * The file the user picked for `kind`, or undefined when he picked none (or a file that cannot be picked, `pickRefusal`: no pick).
 */
const pickedPath = (picks: HelpersSettings, kind: HelperKind): string | undefined => {
  const file = pickedFile(picks, kind);
  return file === undefined || pickRefusal(kind, file) !== undefined
    ? undefined
    : file.replaceAll('\\', '/').toLowerCase();
};

/** Whether some row of `kind` is the file `path` (lower case, `/` between segments). */
const holds = (rows: readonly HelperRow[], kind: HelperKind, path: string): boolean =>
  rows.some((row) => row.kind === kind && row.file.toLowerCase() === path);

/**
 * The file picked for `kind`. Two kinds read one folder, so a ×1 model picked while it was listed as an upscaler (`helpers.upscaler`)
 * reads as the restorer's pick and the upscaler's reads as its default; nothing in the settings is rewritten.
 */
function wantedOf(
  rows: readonly HelperRow[],
  kind: HelperKind,
  picks: HelpersSettings,
): string | undefined {
  const own = pickedPath(picks, kind);
  const owner = HELPER_KIND_TABLE[kind].sharesFolderWith;
  if (owner !== undefined) {
    const stored = pickedPath(picks, owner);
    return own ?? (stored !== undefined && holds(rows, kind, stored) ? stored : undefined);
  }
  const strayed =
    own !== undefined &&
    !holds(rows, kind, own) &&
    kindsSharing(kind).some((other) => holds(rows, other, own));
  return strayed ? undefined : own;
}

/**
 * The pick of `kind` over `rows`: the picked file's row whatever its state (the name compared as the engine's folders are: case folded,
 * `/` between segments); with nothing picked, the crown when it is installed (the studio's own model, which its memory and its keys already
 * know), for a kind with no crown the first installed row the list shows that can run, else none.
 */
export function pickFrom(
  rows: readonly HelperRow[],
  kind: HelperKind,
  picks: HelpersSettings,
): HelperPick {
  const ofKind = rows.filter((row) => row.kind === kind);
  const wanted = wantedOf(rows, kind, picks);
  if (wanted !== undefined) {
    // a name two rows share (one in the kind's own folder, one of a runner that reads another folder) is the kind's own
    const named = ofKind.filter((row) => row.file.toLowerCase() === wanted);
    return {
      kind,
      row: named.find((row) => isOwnFolder(kind, row.runner)) ?? named[0],
      chosen: true,
    };
  }
  const installed = (row: HelperRow): boolean => row.state.state === 'present';
  return {
    kind,
    row: HELPER_KINDS_WITHOUT_DEFAULT.includes(kind)
      ? arrangeRows(ofKind, 'recommended').find((row) => installed(row) && row.reason === undefined)
      : ofKind.find((row) => row.crown && installed(row)),
    chosen: false,
  };
}

/**
 * The sha256 that proves a file is the studio's own download: the hash a seed row pins, or the hash of the origin written when the file
 * landed (by the file's hash when the hash cache has it, else by its kind, name and size); `undefined` for a file nothing proves.
 */
const makeProof = (
  origins: Pick<HelperOriginStore, 'all'>,
  seed: readonly HelperEntry[],
): ((file: LocalHelperFile) => string | undefined) => {
  const pinned = new Set(
    seed.flatMap((entry) => [
      ...(entry.sha256 === undefined ? [] : [entry.sha256]),
      ...(entry.companions ?? []).map((companion) => companion.sha256),
    ]),
  );
  return (file) => {
    if (file.sha256 !== undefined && pinned.has(file.sha256)) {
      return file.sha256;
    }
    const folder = (file.folder ?? HELPER_KIND_TABLE[file.kind].folder).toLowerCase();
    return origins
      .all()
      .find((origin) =>
        file.sha256 === undefined
          ? origin.kind === file.kind &&
            origin.bytes === file.bytes &&
            origin.folder.toLowerCase() === folder &&
            origin.file.toLowerCase() === file.file.toLowerCase()
          : origin.sha256 === file.sha256,
      )?.sha256;
  };
};

/** The rows a query keeps, before the narrowing text. */
const kept = (
  rows: readonly HelperRow[],
  query: { filters: HelperListQuery['filters']; installed: boolean },
) =>
  rows.filter(
    (row) =>
      (!query.installed || row.state.state === 'present') &&
      matchFilters(row, query.filters, HELPER_FACET_FIELDS),
  );

/**
 * Starts a refresh of the lists behind an answer that showed `shown`: at most one runs, and not twice within {@link REFRESH_PAUSE_MS}.
 * `onRefreshed` is told when the refresh brought lists of another time, or another state (a source that failed), than the answer had.
 * `fetchOf` gives a cached answer the last refresh's state while it shows the same lists, so a source that is down says so.
 */
const makeRefreshBehind = (
  deps: Pick<HelperCatalogDeps, 'sources' | 'clock' | 'onRefreshed' | 'refreshPauseMs'>,
): { start: (shown: HubFetchState) => void; fetchOf: (cached: HubFetchState) => HubFetchState } => {
  const pauseMs = deps.refreshPauseMs ?? REFRESH_PAUSE_MS;
  let refreshing = false;
  let lastStart = Number.NEGATIVE_INFINITY;
  let last: HubFetchState | undefined;
  const fetchOf = (cached: HubFetchState): HubFetchState =>
    last !== undefined && last.fetchedAt === cached.fetchedAt ? last : cached;
  const start = (shown: HubFetchState): void => {
    const now = deps.clock.now().getTime();
    if (refreshing || now - lastStart < pauseMs) {
      return;
    }
    refreshing = true;
    lastStart = now;
    deps.sources
      .load()
      .then(
        (lists) => {
          last = lists.fetch;
          if (lists.fetch.fetchedAt !== shown.fetchedAt || lists.fetch.state !== shown.state) {
            deps.onRefreshed?.();
          }
        },
        () => undefined, // a refresh that fails keeps the lists the answer showed; the next call tries again after the pause
      )
      .finally(() => {
        refreshing = false;
      });
  };
  return { start, fetchOf };
};

/** The merged entries by the id of their row: what a page reads its description and examples from. */
function entriesById(entries: readonly HelperEntry[]): Map<HelperId, HelperEntry> {
  const byId = new Map<HelperId, HelperEntry>();
  for (const entry of mergeEntries(entries)) {
    const id = HelperIdSchema.safeParse(`${entry.kind}:${entry.file}`);
    if (id.success) {
      byId.set(id.data, entry);
    }
  }
  return byId;
}

/**
 * The catalog of helper models: one list of the seed, the sources' entries and the files of the folders, the kinds one after another.
 * Nothing here loads a model or downloads a file; the pick is the user's setting and only reads.
 */
export function makeHelperCatalog(deps: HelperCatalogDeps): HelperCatalog {
  const proof = makeProof(deps.origins, deps.seed);
  const owned = (file: LocalHelperFile): boolean => proof(file) !== undefined;
  const refreshBehind = makeRefreshBehind(deps);

  const snapshot = async (options: { cached?: boolean } = {}): Promise<HelperSnapshot> => {
    const [lists, ...found] = await Promise.all([
      options.cached === true ? deps.sources.loadCached() : deps.sources.load(),
      ...SCANNED_KINDS.map((kind) => deps.folders.list(kind)),
    ]);
    const entries = [...deps.seed, ...lists.entries];
    const placed = await placedFiles(deps.folders, entries);
    const rows = buildRows({
      entries,
      local: kindLocalFiles(found.flat(), entries),
      owned,
      thumbs: deps.thumbs,
      queued: deps.queued,
      keySet: deps.keySet,
      engineRuns: deps.engineRuns,
      placed: (folder, file) => placed.get(placeKey(folder, file)),
    });
    return {
      rows,
      entries: entriesById(entries),
      fetch: options.cached === true ? refreshBehind.fetchOf(lists.fetch) : lists.fetch,
      ...(lists.stale === undefined ? {} : { stale: lists.stale }),
    };
  };

  /** What an answer reads: the cached lists (a refresh behind them unless `quiet`) and the decoder rows with the models they fit. */
  const shownRows = async (quiet: boolean): Promise<HelperSnapshot> => {
    const read = await snapshot({ cached: true });
    if (read.stale === true && !quiet) {
      refreshBehind.start(read.fetch);
    }
    return { ...read, rows: withFits(read.rows, (await deps.models?.()) ?? []) };
  };

  return {
    snapshot,
    list: async (query) => {
      const { rows, fetch } = await shownRows(query.cached);
      const shown = kept(rows, query).filter((row) => matchesNarrow(rowText(row), query.narrow));
      const hidden = hiddenCount(rows, rowText, query.narrow, shown.length);
      const page = pageOf(arrangeRows(shown, query.sort), query.cursor, query.limit, hidden);
      return { fetch, ...page };
    },
    facets: async (query) => {
      const { rows } = await shownRows(false);
      const installed = query.installed
        ? rows.filter((row) => row.state.state === 'present')
        : rows;
      return countFacets(
        installed,
        { filters: query.filters, narrow: query.narrow, text: rowText },
        HELPER_FACET_FIELDS,
        { field: query.field, all: query.all },
      );
    },
    detail: async (id) => {
      const { rows, entries, fetch } = await shownRows(false);
      const row = rows.find((one) => one.id === id);
      if (row === undefined) {
        throw new AppError('NOT_FOUND', `No helper model ${id}`, { details: { id } });
      }
      const entry = entries.get(id);
      const description = entry?.description?.trim().slice(0, 4000);
      const pictures = entry === undefined ? [] : picturesOf(entry, deps.thumbs);
      return {
        ...row,
        ...(description ? { description } : {}),
        document: plainDoc(description ?? ''),
        pictures,
        fetch,
      };
    },
    pickOf: async (kind) => pickFrom((await snapshot({ cached: true })).rows, kind, deps.picks()),
    disks: async () =>
      disksOf(deps.folders, proof, [...deps.seed, ...(await deps.sources.loadCached()).entries]),
  };
}

/** The key a file of a model of several files is found by: its folder and path, lower case. */
const placeKey = (folder: string, file: string): string => `${folder}/${file}`.toLowerCase();

/** The files of the models of several files, each found where the engine reads it (one stat per root, never a walk of a model folder) and whole, by {@link placeKey}. */
async function placedFiles(
  folders: HelperFolders,
  entries: readonly HelperEntry[],
): Promise<Map<string, LocalHelperFile>> {
  const wanted = new Map(
    entries
      .filter(isSeveralFiles)
      .flatMap((entry) =>
        entryFiles(entry).map(
          (file) => [placeKey(file.folder, file.file), { entry, file }] as const,
        ),
      ),
  );
  const found = await Promise.all(
    [...wanted].map(async ([key, { entry, file }]) => {
      const at = await folders.find(entry.kind, file.folder, file.file);
      // a file of that name and another size is not the pinned one: a copy of his own, or a damaged one
      return at === undefined || (file.bytes !== undefined && file.bytes !== at.bytes)
        ? []
        : [[key, at] as const];
    }),
  );
  return new Map(found.flat());
}

/**
 * The rows that stand on the file placed at `key`: the models of several files that list it and have their own primary file placed (a
 * VAE the 3B and the 7B share belongs to the 7B only while the 7B is installed). A file no installed row lists belongs to the first row
 * that does, so an interrupted install can still be deleted.
 */
function usersOf(
  entries: readonly HelperEntry[],
  placed: ReadonlyMap<string, LocalHelperFile>,
  key: string,
): HelperId[] {
  const listing = entries
    .filter(isSeveralFiles)
    .filter((entry) => entryFiles(entry).some((file) => placeKey(file.folder, file.file) === key));
  const installed = listing.filter((entry) => {
    const [primary] = entryFiles(entry);
    return primary !== undefined && placed.has(placeKey(primary.folder, primary.file));
  });
  return [...new Set((installed.length > 0 ? installed : listing.slice(0, 1)).map(rowIdOf))];
}

/** The id of the row of an entry. */
const rowIdOf = (entry: HelperEntry): HelperId => helperIdOf(entry.kind, entry.file);

/**
 * Every weight file of the kinds' folders as the deletion inventory takes it, and the files of the models of several files found where the
 * engine reads them (one disk file lists every row that needs it); `proof` says which the studio downloaded; `entries` decide the kind of
 * a file two kinds read.
 */
async function disksOf(
  folders: HelperFolders,
  proof: (file: LocalHelperFile) => string | undefined,
  entries: readonly HelperEntry[],
): Promise<HelperDisk[]> {
  const found = (await Promise.all(SCANNED_KINDS.map((kind) => folders.list(kind)))).flat();
  const placed = await placedFiles(folders, entries);
  const scanned = kindLocalFiles(found, entries).map((file) => ({
    file,
    ids: [helperIdOf(file.kind, file.file)],
  }));
  const beside = [...placed].map(([key, file]) => ({ file, ids: usersOf(entries, placed, key) }));
  return [...scanned, ...beside].map(({ file, ids }) => {
    const proven = proof(file);
    return {
      ids,
      folder: file.folder ?? HELPER_KIND_TABLE[file.kind].folder,
      file: file.file,
      root: file.root,
      readOnly: file.readOnly,
      bytes: file.bytes,
      sha256: file.sha256 ?? proven,
      owned: !file.readOnly && proven !== undefined,
    };
  });
}
