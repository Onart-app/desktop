import { join } from 'node:path';

import {
  HELPER_KIND_TABLE,
  makeHelperCatalog,
  makeHelperLeftovers,
  makeHelperSources,
  makePlanHelperDownload,
} from '@onart/core';
import {
  HELPER_SEED,
  makeHelperCacheFiles,
  makeHelperFolders,
  makeHelperWeb,
  makeLoraHashFile,
  makeFolderOpener,
  makePartFiles,
  makeSqliteHelperOrigins,
  systemClock,
} from '@onart/infra';
import { AppError } from '@onart/contracts';

import { ensureSpace, refuseWhenStopping } from './download-space.ts';
import { DownloadQueue } from './model-download-queue.ts';
import { helpersSettingsOf } from './settings-helpers.ts';
import { keySetOf } from './settings-source-keys.ts';
import { catalogRoots, firstWritable } from './model-roots.ts';

import type { StudioConfig } from './config.ts';
import type { DownloadChain } from './download-space.ts';
import type { LoraHubOverrides } from './lora-hub.ts';
import type { OrderedDownload } from './model-download-queue.ts';
import type {
  Facet,
  HelperCancelInput,
  HelperCancelResult,
  HelperDetail,
  HelperDownloadEvent,
  HelperDownloadResult,
  HelperFacetsQuery,
  HelperId,
  HelperList,
  HelperListQuery,
  HelperOpenFolderInput,
  HelperRowInput,
  Opened,
} from '@onart/contracts';
import type {
  EventBus,
  FitModel,
  FolderOpener,
  HelperCatalog,
  HelperEntry,
  HelperLeftovers,
  HelperOrigin,
  HelperOriginStore,
  ModelRoot,
  ThumbIndex,
} from '@onart/core';
import type { HelperWebOptions, makeHfClient, StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

/** What a test replaces beside the Hugging Face side (`LoraHubOverrides`): the hosts of the two lists, and the Explorer. */
export interface HelperHubOverrides {
  /** OpenModelDB's and GitHub's hosts and the `fetch` that reaches them; the real ones otherwise. A test never reaches the real network. */
  web?: HelperWebOptions | undefined;
  /** Opens a folder; Explorer unless a test brings its own (a test must never use that). */
  opener?: FolderOpener | undefined;
  /** The seed the catalog lists with no network, in place of the studio's (`HELPER_SEED`): a world whose files are not the real size and hash (its hosts serve small ones) brings its own. */
  seed?: readonly HelperEntry[] | undefined;
}

/** The `helpers.*` use cases (the deletes are `ModelDeletionRoutes`'), the catalog the deletes and the pick read, and the shutdown hook. */
export interface HelperHubRoutes {
  /** One page of the rows, the kinds one after another, kept by the filters and narrowed by the typed text. */
  list: (input: HelperListQuery) => Promise<HelperList>;
  /** The counts of the filter popover over the same rows. */
  facets: (input: HelperFacetsQuery) => Promise<Facet[]>;
  /** One row with its source's words. @throws AppError `NOT_FOUND` */
  detail: (input: HelperRowInput) => Promise<HelperDetail>;
  /**
   * Queues one file on the studio's one download chain and answers at once; `helpers.download` events carry the rest. A file here or
   * already queued queues nothing. @throws AppError `NOT_FOUND`, `CONFLICT` (`engine-unreadable`, `no-direct-file`, `not-a-model`,
   * `unverifiable`, `path`, `no-model-root`, `low-disk`, `stopping`, `gated`, `offline`, `rate-limited`)
   */
  download: (input: HelperRowInput) => Promise<HelperDownloadResult>;
  /** Stops one queued or running helper download, or every one without an id (a `.part` stays); idempotent. */
  cancel: (input: HelperCancelInput) => Promise<HelperCancelResult>;
  /** Opens a kind's folder in the first writable model root. @throws AppError `NOT_FOUND` when the folder does not exist yet. */
  openFolder: (input: HelperOpenFolderInput) => Promise<Opened>;
  /** The catalog behind the rows: the deletion inventory reads its disks, the model files answer the pick from it. */
  catalog: HelperCatalog;
  /** The row ids queued or downloading, with the folder each is written under (what a delete and a prune leave alone). */
  queued: () => { id: HelperId; folder: string }[];
  /** The origins of the files the studio downloaded; a purge ends a deleted file's. */
  origins: HelperOriginStore;
  /** The helper files on the studio's chain with their place on it (`models.downloads` merges them with the other queues'). */
  downloads: () => OrderedDownload[];
  /** The `.part` leftovers of helper files the studio can prove its own (`models.endedDownloads | deleteLeftover` list and delete them). */
  leftovers: HelperLeftovers;
  /** The name the catalog's list shows for a row (what the failed and stopped rows are named by); `undefined` for a file the catalog has no row for. */
  titleOf: (id: string) => Promise<string | undefined>;
  /** Studio shutdown: stops the downloads; nothing is published after. */
  stop: () => Promise<void>;
}

/** What `buildHelperHub` is built from. */
export interface HelperHubContext {
  /** The config now in force, read at each use: `paths.models` and `helpers` set by `settings.set` apply to the next call. */
  config: () => StudioConfig;
  dataDir: string;
  database: StudioDatabase;
  bus: EventBus;
  log: Logger;
  /** The studio's one download chain (built in `model-services.ts`, shared with the other catalogs). */
  chain: DownloadChain;
  /** The studio's one Hugging Face client (one rate view for every hub). */
  client: ReturnType<typeof makeHfClient>;
  /** The installed image models with the preview decoder each needs when it is known: what a decoder row says it fits. */
  models: () => Promise<readonly FitModel[]>;
  /** The studio's picture index (shared with the other hubs): the examples of a row are registered in it and served by `/hub/images`. */
  thumbs: ThumbIndex;
  overrides?: HelperHubOverrides | undefined;
  /** The Hugging Face side's overrides: the roots, the list freshness and the retry pause. */
  hub?: LoraHubOverrides | undefined;
  /** Whether the running engine has our nobg cut-out node, read at each call (absent: it is taken as there): a nobg file reads `engine-unreadable` without it. */
  nobg?: (() => boolean) | undefined;
}

/** What the queue keeps per file for its events and for the end of the download. */
interface HelperMeta {
  readonly id: HelperId;
  /** The name its list row shows (`InSPyReNet base`): what the downloads list names the file by. */
  readonly title: string;
  /** The file's name in the kind's folder; `models.downloads` shows it. */
  readonly name: string;
  /** The folder it is written under, relative to the root. */
  readonly folder: string;
  /** The size of every file of the press this file is queued with: the row's progress is the sum over them. */
  readonly rowBytes: number;
  /** What to store when the file has landed; its `sha256` is the one the downloader read. */
  readonly origin: Omit<HelperOrigin, 'sha256'>;
}

/** The queue's key of one file of a row (a row of several files queues one entry a file). */
const helperKey = (id: HelperId, role: string): string => `helper\u0000${id}\u0000${role}`;

type HelperQueue = DownloadQueue<HelperMeta>;

/**
 * Where a row's download stands, its files taken as one: the files on the queue and the ones that landed make `rowBytes`, so the
 * progress is the sum of the files' (a single file reports its own). `undefined` when no file of the row is on the queue.
 */
const rowProgress = (queue: HelperQueue, id: HelperId) => {
  const files = queue.entries().filter((entry) => entry.meta.id === id);
  const [first] = files;
  if (first === undefined) {
    return undefined;
  }
  const alone = files.length === 1 && first.meta.rowBytes === first.total;
  const left = files.reduce((sum, entry) => sum + entry.total - entry.received, 0);
  const total = first.meta.rowBytes;
  const received = alone ? first.received : total - left;
  const running = alone ? first.state === 'downloading' : received > 0;
  return {
    first,
    state: running ? ('downloading' as const) : ('queued' as const),
    received,
    total,
    percent: alone ? first.percent : Math.floor((received * 100) / total),
  };
};

/** Where a queued helper download stands, as a row's state tells it; `undefined` for none. */
const queuedState = (queue: HelperQueue, id: HelperId) => {
  const row = rowProgress(queue, id);
  if (row === undefined) {
    return undefined;
  }
  return row.state === 'queued'
    ? ({ state: 'queued' } as const)
    : ({
        state: 'downloading',
        received: row.received,
        total: row.total,
        percent: row.percent,
      } as const);
};

/** The helper rows of the queue as `models.downloads` lists them (a row of several files is one download), with their place on the chain. */
const activeOf = (queue: HelperQueue): OrderedDownload[] =>
  [...new Set(queue.entries().map((entry) => entry.meta.id))].flatMap((id) => {
    const row = rowProgress(queue, id);
    return row === undefined
      ? []
      : [
          {
            order: row.first.order,
            download: {
              catalog: 'helpers' as const,
              id,
              title: row.first.meta.title,
              name: row.first.meta.name,
              state: row.state,
              received: row.received,
              total: row.total,
              percent: row.percent,
            },
          },
        ];
  });

/** The sources of the catalog's lists: Hugging Face, OpenModelDB and GitHub, cached under `cacheDir`. */
const sourcesOf = (
  { client, overrides = {}, hub = {} }: Pick<HelperHubContext, 'client' | 'overrides' | 'hub'>,
  cacheDir: string,
) =>
  makeHelperSources({
    hub: client,
    web: makeHelperWeb(overrides.web),
    cache: makeHelperCacheFiles(cacheDir),
    clock: systemClock,
    ttlMs: hub.ttlMs,
    retryMs: hub.retryMs,
  });

/** The `.part` leftovers of helper files: only at the place a download of the studio's writes (a catalog row's or an origin's), in the first writable root. */
const helperLeftoversOf = (
  catalog: HelperCatalog,
  origins: HelperOriginStore,
  roots: () => readonly ModelRoot[],
): HelperLeftovers =>
  makeHelperLeftovers({
    catalog,
    origins,
    parts: makePartFiles(),
    root: () => firstWritable(roots())?.path,
  });

/** The queue of helper downloads on the studio's one chain; `helpers.download` events carry its progress, and a landed file keeps its origin. */
const makeHelperQueue = (
  {
    bus,
    chain,
    log,
  }: Pick<HelperHubContext, 'chain'> & { log: Logger; bus: Pick<EventBus, 'publish'> },
  origins: HelperOriginStore,
): HelperQueue => {
  const queue: HelperQueue = new DownloadQueue<HelperMeta>({
    run: chain.run,
    nextOrder: chain.next,
    log,
    what: 'helper model',
    onDownloaded: (entry, outcome) => {
      const { origin, id } = entry.meta;
      try {
        if (outcome.sha256 === undefined) {
          throw new AppError('INTERNAL', 'The downloader reported no sha256');
        }
        origins.put({ ...origin, sha256: outcome.sha256 });
        log.info({ id, sha256: outcome.sha256 }, 'a helper model was downloaded');
      } catch (error) {
        log.error({ err: error, id }, 'cannot store the origin of a downloaded helper model');
      }
    },
    publish: (entry, state, error) => {
      const { id } = entry.meta;
      const row = rowProgress(queue, id);
      // a file that landed while another of its row is still on the queue is progress, the row's end is its last file's
      const rowState = state === 'downloaded' && row !== undefined ? 'downloading' : state;
      const data: HelperDownloadEvent = {
        id,
        name: entry.meta.name,
        state: rowState,
        received:
          rowState === 'downloaded' ? entry.meta.rowBytes : (row?.received ?? entry.received),
        total: entry.meta.rowBytes,
        percent: rowState === 'downloaded' ? 100 : (row?.percent ?? entry.percent),
        ...(error === undefined ? {} : { error }),
      };
      bus.publish({ type: 'helpers.download', data });
      if (rowState === 'downloaded') {
        bus.publish({ type: 'helpers.hub', data: { what: 'installed' } });
      }
    },
  });
  return queue;
};

/** What the `helpers.download` use case works with. */
interface HelperDownloadDeps {
  queue: HelperQueue;
  plan: ReturnType<typeof makePlanHelperDownload>;
  chain: DownloadChain;
}

/** The `helpers.download` use case: plans the file, makes room for it and queues it on the chain; a file that is here or queued answers with its row alone. */
async function downloadHelper(
  id: HelperId,
  { queue, plan, chain }: HelperDownloadDeps,
): Promise<HelperDownloadResult> {
  refuseWhenStopping(queue);
  const planned = await plan(id);
  if (planned.kind !== 'ready') {
    return { row: planned.row };
  }
  const { files, root } = planned;
  await ensureSpace(
    chain.disk,
    root,
    files.map(({ source, origin }) => ({
      folder: source.folder,
      name: origin.file.split('/').at(-1) ?? origin.file,
      bytes: source.bytes,
    })),
  );
  // From here on nothing awaits until the files are queued, so two calls never queue them twice.
  refuseWhenStopping(queue);
  const rowBytes = files.reduce((sum, { source }) => sum + source.bytes, 0);
  queue.enqueue(
    files.map(({ role, source, origin }) => ({
      key: helperKey(id, role),
      meta: {
        id,
        title: planned.row.name,
        name: origin.file,
        folder: source.folder,
        rowBytes,
        origin,
      },
      source,
      root,
    })),
  );
  return { row: planned.row };
}

/**
 * The helper-model catalog: core's sources, rows, order and download plan over infra's Hugging Face client, the OpenModelDB
 * and GitHub lists, the folders' scan and the `helper_origins` table. A download runs on the studio's one chain, is verified by the
 * downloader against its sha256 or git blob id, and on landing stores its origin. A change of the list, of what is installed or of a
 * download goes to the event stream as `helpers.hub` and `helpers.download`. Nothing here picks a model: the pick is the user's setting.
 */
export function buildHelperHub(context: HelperHubContext): HelperHubRoutes {
  const { config, dataDir, database, bus, log, chain, client, overrides = {}, hub = {} } = context;
  const { nobg } = context;
  const hubLog = log.child({ module: 'helpers' });
  const cacheDir = join(dataDir, 'cache', 'hub', 'helpers');
  const roots = (): readonly ModelRoot[] => hub.roots ?? catalogRoots(config());
  const origins = makeSqliteHelperOrigins(database.db);
  const hashes = makeLoraHashFile(join(dataDir, 'cache', 'models.json'));
  const queue = makeHelperQueue({ bus, chain, log: hubLog }, origins);
  let stopped = false;
  const keySet = keySetOf(config);
  const folders = makeHelperFolders({ roots, hashes: () => hashes.load() });
  const catalog = makeHelperCatalog({
    sources: sourcesOf(context, cacheDir),
    seed: overrides.seed ?? HELPER_SEED,
    folders,
    thumbs: context.thumbs,
    origins,
    queued: (id) => queuedState(queue, id),
    picks: () => helpersSettingsOf(config()),
    models: context.models,
    clock: systemClock,
    keySet,
    engineRuns: nobg === undefined ? undefined : (runner) => runner !== 'nobg' || nobg(),
    // the lists changed behind an answer: whoever shows them asks again
    onRefreshed: () => {
      if (!stopped) {
        bus.publish({ type: 'helpers.hub', data: { what: 'list' } });
      }
    },
  });
  const plan = makePlanHelperDownload({ catalog, hub: client, folders, roots, keySet });
  const opener = overrides.opener ?? makeFolderOpener();

  return {
    list: (input) => catalog.list(input),
    facets: (input) => catalog.facets(input),
    detail: ({ id }) => catalog.detail(id),
    download: ({ id }) => downloadHelper(id, { queue, plan, chain }),
    cancel: async ({ id }) => {
      const stoppedIds = (
        id === undefined
          ? await queue.cancel()
          : await queue.cancelMatching((meta) => meta.id === id)
      ).map((entry) => entry.meta.id);
      return { cancelled: stoppedIds };
    },
    openFolder: async ({ kind }) => {
      const root = firstWritable(roots());
      await opener.open(join(root?.path ?? '', HELPER_KIND_TABLE[kind].folder));
      return { opened: true };
    },
    catalog,
    queued: () =>
      queue.entries().map((entry) => ({ id: entry.meta.id, folder: entry.meta.folder })),
    origins,
    downloads: () => activeOf(queue),
    leftovers: helperLeftoversOf(catalog, origins, roots),
    titleOf: async (id) => (await catalog.snapshot()).rows.find((row) => row.id === id)?.name,
    stop: async () => {
      stopped = true;
      await queue.stop();
    },
  };
}
