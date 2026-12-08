import { join } from 'node:path';

import { sourceFileName } from '@onart/contracts';
import {
  makeHubDetail,
  makeHubFiller,
  makeHubList,
  makeHubImage,
  makeKeyRefusals,
  makePlanLoraDownload,
  makeRepoLoader,
  withCivitai,
} from '@onart/core';
import {
  makeCivitaiClient,
  makeHubCacheFiles,
  makeHubImageFiles,
  makeOwnerCacheFile,
  makeSharpResizer,
  makeSqliteLoraOrigins,
  systemClock,
  systemTimers,
} from '@onart/infra';

import { ensureSpace, refuseWhenStopping } from './download-space.ts';
import { installedKeeps } from './hub-cache-keeps.ts';
import { keySetOf, sourceKeyOf } from './settings-source-keys.ts';
import { announcing, DownloadQueue, hubActiveOf, hubDownloadsOf } from './model-download-queue.ts';
import { withEntryThumbs } from './entry-thumbs.ts';
import { withHelperPictures } from './helper-pictures.ts';
import { catalogRoots } from './model-roots.ts';

import type { StudioConfig } from './config.ts';
import type { DownloadChain } from './download-space.ts';
import type { EntryThumb, RemoteThumbs } from './entry-thumbs.ts';
import type { OrderedDownload } from './model-download-queue.ts';
import type {
  Facet,
  HubDetail,
  HubDetailInput,
  HubFacetsInput,
  HubList,
  HubListInput,
  LoraCancelInput,
  LoraCancelResult,
  LoraDownloadEvent,
  LoraDownloadInput,
  LoraDownloadResult,
} from '@onart/contracts';
import type {
  AdapterRegistry,
  EventBus,
  HubSwap,
  HubImageUseCase,
  KeyRefusals,
  LoraCatalog,
  LoraOrigin,
  LoraOriginStore,
  ModelRoot,
  ThumbIndex,
  Timers,
} from '@onart/core';
import type { HelperPictures, makeHfClient, StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

/**
 * What a test replaces in the Hugging Face side: where the API lives and the `fetch` that reaches it (the real
 * `huggingface.co` otherwise), the model roots a LoRA goes into, the filler's timers and its knobs, and the list's
 * freshness. A test never reaches the real Hugging Face.
 */
export interface LoraHubOverrides {
  /** The `fetch` of the HF client; a test rewrites `https://huggingface.co` to its fake host. */
  fetch?: typeof fetch;
  /** The origin of the HF API; `https://huggingface.co`. */
  baseUrl?: string;
  /** How Civitai is reached (the real `civitai.com` otherwise; the HF `fetch` above when a test gave one): a test stands its fake in, with a clock that does not wait. */
  civitai?: {
    fetch?: typeof fetch;
    baseUrl?: string;
    now?: () => number;
    sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  };
  /** The model roots (the first that is not read-only gets the file); the config's own otherwise. */
  roots?: readonly ModelRoot[];
  /** The shipped thumbnail of a «Дифузія» entry; the template package's (`templateThumb`) otherwise. A test or the world brings its own for entries it makes up. */
  entryThumb?: EntryThumb;
  /** The filler's pauses and its throttle; real timers otherwise. */
  timers?: Timers;
  /** How long a fetched list is fresh; one hour. */
  ttlMs?: number;
  /** The pause after a failed refresh with no time of its own; a minute. */
  retryMs?: number;
  /** The smallest a file of a repo is to count as a model of the «Дифузія» catalog (a gigabyte); a test lists files it can serve. */
  minModelBytes?: number;
  /** The background filler's knobs (core's `HubFillerDeps`). */
  filler?: { concurrency?: number; headerCap?: number; floor?: number; throttleMs?: number };
}

/** The `loras.hubList | hubDetail | download | cancelDownload` use cases, the thumbnail route and the shutdown hook. */
export interface LoraHubRoutes {
  /**
   * One page (50 rows by default) of the cached list for the model's hub bases, sorted, kept by the `filters` and narrowed by
   * the typed text on the backend, with `total` and the `next` cursor; hands repos without detail to the background filler.
   */
  hubList: (input: HubListInput) => Promise<HubList>;
  /** The counts of the filter popover over the same rows as `hubList`, one `Facet` per field. */
  hubFacets: (input: HubFacetsInput) => Promise<Facet[]>;
  /** One repo in full: README excerpt, pictures, trigger words, files with verdicts and local state. */
  hubDetail: (input: HubDetailInput) => Promise<HubDetail>;
  /**
   * Queues one LoRA file on the studio's one download chain and answers at once; `loras.download` events carry the
   * rest. A present or already queued file queues nothing.
   * @throws AppError `NOT_FOUND`, `UNSUPPORTED_BY_MODEL`, `CONFLICT` (`no-model-root`, `low-disk`, `stopping`,
   * `gated`, `path`, `offline`, `rate-limited`)
   */
  download: (input: LoraDownloadInput) => Promise<LoraDownloadResult>;
  /** Stops one queued or running LoRA download (a `.part` stays); idempotent. */
  cancelDownload: (input: LoraCancelInput) => Promise<LoraCancelResult>;
  /** The LoRA files queued or downloading now, with their place on the chain (`models.downloads` merges it with the others'). */
  downloads: () => OrderedDownload[];
  /**
   * The name a repo has in the catalog when it is not the repo's own last segment (a Civitai model's name, which its id `civitai/<number>`
   * does not carry), read from the repo the hub has cached; `undefined` when the hub holds none or the name is the id's. What the failed and stopped rows are named by.
   */
  titleOf: (repo: string) => Promise<string | undefined>;
  /** The name of an adapter (its manifest's label), or `undefined` for one the studio does not know: what a LoRA's row calls the model it is for. */
  modelNameOf: (model: string) => string | undefined;
  /**
   * The pictures behind `GET /hub/images/<key>`: the original and its `?w=` WebP previews, `null` for a key
   * the studio never registered.
   */
  image: HubImageUseCase;
  /** Studio shutdown: stops the filler, in-flight picture fetches and the downloads; nothing is published after. */
  stop: () => Promise<void>;
}

/** What `buildLoraHub` is built from. */
export interface LoraHubContext {
  /** The config now in force, read at each use: `paths.models` set by `settings.set` is the next download's root. */
  config: () => StudioConfig;
  dataDir: string;
  database: StudioDatabase;
  adapters: AdapterRegistry;
  bus: EventBus;
  log: Logger;
  /** The installed-file catalog: it judges and lists the files, and takes the verified hash of a download. */
  catalog: LoraCatalog;
  /** The studio's one download chain (built in `model-services.ts`, shared with the model files). */
  chain: DownloadChain;
  /** Lets a newer revision of an installed file take its path (the model deletes' holding folder and undo). */
  swap: HubSwap;
  /** The studio's one Hugging Face client (built in `model-services.ts`, shared with the LLM hub: one rate view). */
  client: ReturnType<typeof makeHfClient>;
  /** The picture index shared with the LLM hub (built in `model-services.ts`). */
  thumbs: ThumbIndex;
  /** The shipped thumbnail of a «Дифузія» entry: the picture route serves `entry:<id>` pictures from it, never from the network. */
  entryThumb: EntryThumb;
  /** The pictures of the entries built from the templates index; the picture route fetches them when no thumbnail is shipped. */
  remoteThumbs?: RemoteThumbs | undefined;
  /** The fetch of the helper catalog's example pictures (OpenModelDB's hosts); the picture route answers their addresses from it. */
  helperPictures?: HelperPictures | undefined;
  overrides?: LoraHubOverrides | undefined;
}

/** What the LoRA queue keeps per file for its events and for the end of the download. */
interface LoraMeta {
  readonly repo: string;
  readonly path: string;
  /** The adapter the file was queued for: `models.downloads` tells it, so a stopped download can be queued again. */
  readonly model: LoraDownloadInput['model'];
  /** The catalog name the file will have (`hf\owner\repo\x.safetensors`). */
  readonly name: string;
  /** The name its catalog row shows (a Civitai LoRA's is its model's name): what the downloads list names the file by. */
  readonly title: string;
  /** The name of the adapter the file was queued for (its manifest's label), when the studio knows it. */
  readonly modelName?: string;
  /** Where the file lands, for the catalog's hash seed. */
  readonly target: string;
  /** What to store when the file has landed and is verified. */
  readonly origin: LoraOrigin;
  /** Set for a newer revision of an installed file: the old file's hash, learnt when it was moved aside, ends its origin row once this file has landed. */
  readonly swapped?: { sha256?: string | undefined };
}

/** A LoRA file's identity in the queue: `lora\0repo\0path`. */
const loraKey = (repo: string, path: string): string => `lora\u0000${repo}\u0000${path}`;

/**
 * The queue of LoRA downloads on the studio's one chain. Its `publish` turns an entry into a `loras.download` event;
 * when a file has landed and passed the downloader's check (size and pinned sha256), `onDownloaded` first stores where
 * the file came from and hands the catalog the verified hash, so no one hashes it again. `onDownloaded` is not
 * silenced by shutdown (the event is), so a file that lands as the studio stops keeps its origin. A file Civitai refused for want of a key
 * (`gated`) is remembered in `refusals` before its event goes out, so the list the event rebuilds shows that model locked.
 */
const makeLoraQueue = (
  {
    bus,
    chain,
    catalog,
    log,
  }: Pick<LoraHubContext, 'chain' | 'catalog'> & { log: Logger; bus: Pick<EventBus, 'publish'> },
  origins: LoraOriginStore,
  refusals: Pick<KeyRefusals, 'add'>,
): DownloadQueue<LoraMeta> => {
  const remember = ({ origin, target, repo, path, swapped }: LoraMeta): void => {
    try {
      if (swapped?.sha256 !== undefined) {
        origins.remove(swapped.sha256);
      }
      origins.put(origin);
      catalog.rememberHash(target, origin.sha256);
      log.info({ repo, path, sha256: origin.sha256 }, 'a LoRA was downloaded');
    } catch (error) {
      log.error({ err: error, repo, path }, 'cannot store the origin of a downloaded LoRA');
    }
  };
  const queue: DownloadQueue<LoraMeta> = new DownloadQueue<LoraMeta>({
    run: chain.run,
    nextOrder: chain.next,
    log,
    what: 'LoRA',
    // a repo's files are one download: its row, «Завантаження» and the top bar say one figure for it
    ownerOf: (meta) => meta.repo,
    onDownloaded: (entry) => {
      remember(entry.meta);
    },
    publish: (entry, state, error) => {
      const { repo, path, model, name } = entry.meta;
      // a Civitai file refused for want of a key: that model's download stands locked from the list that the event below rebuilds
      if (state === 'failed' && error?.reason === 'gated') {
        refusals.add(repo);
      }
      const data: LoraDownloadEvent = {
        repo,
        path,
        model,
        name,
        state,
        received: entry.received,
        total: entry.total,
        percent: entry.percent,
        ...(error === undefined ? {} : { error }),
        run: queue.runOf(entry),
      };
      bus.publish({ type: 'loras.download', data });
    },
  });
  return queue;
};

/**
 * `loras.download`: plans the file (core), checks the space of the volume, then queues it as a batch of one. A file
 * that is present or already queued answers its state and queues nothing.
 */
const makeDownload =
  ({
    plan,
    queue,
    chain,
    swap,
    modelNameOf,
  }: {
    plan: ReturnType<typeof makePlanLoraDownload>;
    queue: DownloadQueue<LoraMeta>;
    chain: DownloadChain;
    swap: HubSwap;
    /** The name of an adapter (its manifest's label), or `undefined` for one the studio does not know. */
    modelNameOf: (model: string) => string | undefined;
  }) =>
  async (input: LoraDownloadInput): Promise<LoraDownloadResult> => {
    refuseWhenStopping(queue);
    const planned = await plan(input);
    if (planned.kind !== 'ready') {
      return { file: planned.file };
    }
    const { source, root, plan: install, origin, replaces } = planned;
    const swapped: { sha256?: string | undefined } = {};
    await ensureSpace(chain.disk, root, [
      { folder: source.folder, name: install.name, bytes: source.bytes },
    ]);
    // From here on nothing awaits until the file is queued, so two calls never queue it twice.
    refuseWhenStopping(queue);
    const label = modelNameOf(input.model);
    queue.enqueue([
      {
        key: loraKey(input.repo, input.path),
        meta: {
          repo: input.repo,
          path: input.path,
          model: input.model,
          ...(label === undefined ? {} : { modelName: label }),
          name: install.catalogName,
          title: origin.label,
          target: join(root, ...source.folder.split('/'), sourceFileName(source)),
          origin,
          ...(replaces === undefined ? {} : { swapped }),
        },
        source,
        root,
        ...(replaces === undefined
          ? {}
          : {
              // the old file moves aside only when this one is verified, and comes back if it cannot land
              makeRoom: async () => {
                const held = await swap.hold(replaces);
                swapped.sha256 = held.sha256;
                return held.undo;
              },
            }),
      },
    ]);
    return { file: planned.file };
  };

/**
 * The pictures behind `GET /hub/images/<key>`: the original and its WebP previews of every registered key. A «Дифузія»
 * entry's committed thumbnail (`entry:<id>`) is read from the package, any other picture is fetched from Hugging Face. With them the
 * author pictures of `GET /hub/owners/<name>/picture`, whose files and thumbnails are the same cache.
 */
const buildHubImage = ({
  client,
  entryThumb,
  remoteThumbs,
  helperPictures,
  cacheDir,
  index,
  signal,
}: {
  client: LoraHubContext['client'];
  entryThumb: EntryThumb;
  remoteThumbs?: RemoteThumbs | undefined;
  helperPictures?: HelperPictures | undefined;
  cacheDir: string;
  index: ThumbIndex;
  signal: AbortSignal;
}): HubImageUseCase =>
  makeHubImage({
    client: withHelperPictures(withEntryThumbs(client, entryThumb, remoteThumbs), helperPictures),
    images: makeHubImageFiles(join(cacheDir, 'images')),
    resizer: makeSharpResizer(),
    index,
    signal,
    ownerCache: makeOwnerCacheFile(cacheDir),
    clock: systemClock,
  });

/**
 * The catalog's hub client with Civitai in it: the Hugging Face client, and Civitai's over the key the user stored, read from the live
 * settings at each call (a key stored or removed is in force at once). A test's `fetch` (the fake Hugging Face's) reaches Civitai too and
 * refuses what it does not serve, so a test never reaches the real Civitai.
 */
const hubClientOf = (
  client: LoraHubContext['client'],
  config: LoraHubContext['config'],
  overrides: LoraHubOverrides,
) =>
  withCivitai(
    client,
    makeCivitaiClient({
      ...(overrides.fetch === undefined ? {} : { fetch: overrides.fetch }),
      ...overrides.civitai,
      key: () => sourceKeyOf(config(), 'civitai'),
    }),
  );

/**
 * The JSON cache of the hub under `dir`. The records and headers of the files that are installed stay when it is trimmed; the
 * first trim runs at once.
 */
const cacheOf = (dir: string, origins: ReturnType<typeof makeSqliteLoraOrigins>) => {
  const cache = makeHubCacheFiles(dir, { installed: installedKeeps(origins) });
  void cache.trim();
  return cache;
};

/**
 * The background filler of the hub's repos: it tells the list which repos it has read (their rows are built again
 * alone) and then the event stream (`loras.hub`) on the bus itself, which does not make every list build all its rows again.
 */
const fillerOf = (
  client: ReturnType<typeof hubClientOf>,
  cache: ReturnType<typeof makeHubCacheFiles>,
  hubs: {
    bus: Pick<EventBus, 'publish'>;
    /** The list's `changed`, read at each change: the list is built after the filler. */
    list: () => (repos?: readonly string[]) => void;
  },
  overrides: LoraHubOverrides,
) =>
  makeHubFiller({
    client,
    cache,
    clock: systemClock,
    timers: overrides.timers ?? systemTimers,
    onChanged: (model, repos) => {
      hubs.list()(repos);
      hubs.bus.publish({ type: 'loras.hub', data: { model } });
    },
    ...overrides.filler,
  });

/**
 * The LoRA hub: core's list, detail, filler, planner and thumbnail use cases over infra's Hugging
 * Face client, JSON cache, thumbnail files and `lora_origins` table. A download goes through the studio's one
 * download chain (the model files' too), is verified by the downloader against the pinned sha256, and on `downloaded`
 * stores its origin and seeds the catalog's hash, so `loras.list` shows the file with its label and words at once.
 * The filler's changes and the downloads' progress go to the event stream as `loras.hub` and `loras.download`.
 */
export const buildLoraHub = (context: LoraHubContext): LoraHubRoutes => {
  const {
    config,
    dataDir,
    database,
    adapters,
    bus,
    log,
    catalog,
    chain,
    swap,
    client,
    thumbs: index,
    overrides = {},
  } = context;
  const hubLog = log.child({ module: 'loras' });
  const refusals = makeKeyRefusals(keySetOf(config));
  const hub = hubClientOf(client, config, overrides);
  const origins = makeSqliteLoraOrigins(database.db);
  const cacheDir = join(dataDir, 'cache', 'hub');
  const cache = cacheOf(cacheDir, origins);
  let listChanged: (repos?: readonly string[]) => void = () => undefined;
  const announced = announcing(bus, () => {
    listChanged();
  });
  const queue = makeLoraQueue({ bus: announced, chain, catalog, log: hubLog }, origins, refusals);
  const filler = fillerOf(hub, cache, { bus, list: () => listChanged }, overrides);
  const loader = makeRepoLoader({ client: hub, cache, clock: systemClock });
  const shared = {
    client: hub,
    cache,
    catalog,
    manifests: (id: string) => adapters.get(id)?.manifest,
    clock: systemClock,
    thumbs: index,
    downloads: hubDownloadsOf(queue, loraKey),
    keySet: keySetOf(config),
    refused: refusals.ids,
  };
  const retry = overrides.retryMs === undefined ? {} : { retryMs: overrides.retryMs };
  const { list, facets, source, changed } = makeHubList({
    ...shared,
    ...retry,
    fill: (model, repos) => {
      filler.enqueue(model, repos);
    },
    ...(overrides.ttlMs === undefined ? {} : { ttlMs: overrides.ttlMs }),
  });
  listChanged = changed;
  const roots = () => overrides.roots ?? catalogRoots(config());
  const plan = makePlanLoraDownload({ ...shared, source, roots, loader, swap });
  const stopping = new AbortController();
  const modelNameOf = (model: string): string | undefined => adapters.get(model)?.manifest.label;
  return {
    hubList: list,
    hubFacets: facets,
    hubDetail: makeHubDetail({ ...shared, ...retry, source, filler, loader }),
    download: makeDownload({ plan, queue, chain, swap, modelNameOf }),
    cancelDownload: async ({ repo, path }) => ({
      cancelled: await queue.cancelOne(loraKey(repo, path)),
    }),
    downloads: () => hubActiveOf(queue, 'loras'),
    titleOf: async (repo) => (await cache.repo(repo))?.data.repo.title,
    modelNameOf,
    image: buildHubImage({ ...context, cacheDir, index, signal: stopping.signal }),
    stop: async () => {
      stopping.abort();
      await Promise.allSettled([filler.stop(), queue.stop()]);
    },
  };
};
