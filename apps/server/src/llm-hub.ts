import { join } from 'node:path';

import { sourceFileName } from '@onart/contracts';
import {
  imageCandidates,
  imagePath,
  makeLlmHubDetail,
  makeLlmHubFiller,
  makeLlmHubList,
  makeLlmRepoLoader,
  makePlanLlmDownload,
  servedDoc,
} from '@onart/core';
import { makeLlmCacheFiles, systemClock, systemTimers } from '@onart/infra';

import { ensureSpace, refuseWhenStopping } from './download-space.ts';
import { installedKeeps } from './hub-cache-keeps.ts';
import { announcing, DownloadQueue, hubActiveOf, hubDownloadsOf } from './model-download-queue.ts';
import { keySetOf } from './settings-source-keys.ts';

import type { StudioConfig } from './config.ts';
import type { DownloadChain } from './download-space.ts';
import type { OrderedDownload, QueueFile } from './model-download-queue.ts';
import type { LoraHubOverrides } from './lora-hub.ts';
import type { WiredLlm } from './llm-runtime.ts';
import type {
  Facet,
  LlmDownloadCancelInput,
  LlmDownloadCancelResult,
  LlmDownloadEvent,
  LlmDownloadInput,
  LlmDownloadResult,
  LlmHubDetail,
  LlmHubDetailInput,
  LlmHubFacetsInput,
  LlmHubList,
  LlmHubListInput,
} from '@onart/contracts';
import type {
  EventBus,
  GpuProbe,
  HubSwap,
  LlmDownloadPlan,
  LlmOrigin,
  LlmRepoRaw,
  MemoryProbe,
  ThumbIndex,
} from '@onart/core';
import type { makeHfClient } from '@onart/infra';
import type { Logger } from 'pino';

/** The `llm.hubList | hubFacets | hubDetail | download | cancelDownload` use cases and the shutdown hook. */
export interface LlmHubRoutes {
  /**
   * One page (50 rows by default) of the cached GGUF catalog (the shortlist and allow-listed authors) or a wide search, sorted, filtered by
   * `filters` («Підтримуються» and no 18+ by default), kept to the installed ones by `installed` and narrowed by the typed text on the
   * backend, with `total` and the `next` cursor; repos without detail go to the background filler.
   */
  hubList: (input: LlmHubListInput) => Promise<LlmHubList>;
  /** The counts of the filter popover over the same rows as `hubList`, one `Facet` per field. */
  hubFacets: (input: LlmHubFacetsInput) => Promise<Facet[]>;
  /** One repo in full: README excerpt, pictures, quants and projectors with their fit. */
  hubDetail: (input: LlmHubDetailInput) => Promise<LlmHubDetail>;
  /**
   * Queues one quant, then its vision projector when the repo has one and none is in that folder, each as a batch of its
   * own on the studio's one download chain (so each can be stopped alone), and answers at once; `llm.download` events
   * carry the rest. A file that is present or queued queues nothing. A download never activates the model.
   * @throws AppError `NOT_FOUND`, `CONFLICT` (`split`, `outdated`, `path`, `no-model-root`, `low-disk`, `stopping`,
   * `offline`, `rate-limited`, `gated`)
   */
  download: (input: LlmDownloadInput) => Promise<LlmDownloadResult>;
  /** Stops one queued or running GGUF download (a `.part` stays); idempotent. */
  cancelDownload: (input: LlmDownloadCancelInput) => Promise<LlmDownloadCancelResult>;
  /** The GGUF files (models and projectors) queued or downloading now, with their place on the chain (`models.downloads` merges it with the others'). */
  downloads: () => OrderedDownload[];
  /** Studio shutdown: stops the filler and the downloads; nothing is published after. */
  stop: () => Promise<void>;
}

/** What `buildLlmHub` is built from. */
export interface LlmHubContext {
  /** The config now in force, read at each use: whether a source's token is stored decides the lock of a gated repo. */
  config: () => StudioConfig;
  dataDir: string;
  bus: EventBus;
  log: Logger;
  gpu: GpuProbe;
  /** The studio's ONE memory probe (the fit of a quant against the PC's RAM). */
  memory: MemoryProbe;
  /** The runtime wired beside it: the installed files, the origins, the model roots, the hashes of landed files. */
  llm: WiredLlm;
  /** The studio's one Hugging Face client (the LoRA hub uses the same, so there is one rate view). */
  client: ReturnType<typeof makeHfClient>;
  /** The picture index shared with the LoRA hub: `GET /hub/images/<key>` serves what either registered. */
  thumbs: ThumbIndex;
  /** The studio's one download chain. */
  chain: DownloadChain;
  /** Lets a newer revision of an installed file take its path (the model deletes' holding folder and undo). */
  swap: HubSwap;
  overrides?: LoraHubOverrides | undefined;
}

/** What the queue keeps per file for its events and for the end of the download. */
interface LlmMeta {
  readonly repo: string;
  readonly path: string;
  /** The installed id the file will have (`hf/unsloth/x-GGUF/x-Q4_K_M.gguf`). */
  readonly name: string;
  /** The name its catalog row shows: what the downloads list names the file by. */
  readonly title: string;
  readonly role: 'model' | 'projector';
  /** Where the file lands, for the catalog's hash seed. */
  readonly target: string;
  /** What to store when the file has landed and is verified. */
  readonly origin: LlmOrigin;
  /** Set for a newer revision of an installed file: the old file's hash, learnt when it was moved aside, ends its origin row once this file has landed. */
  readonly swapped?: { sha256?: string | undefined };
}

/** A GGUF file's identity in the queue: `llm\0repo\0path`. */
const llmKey = (repo: string, path: string): string => `llm\u0000${repo}\u0000${path}`;

/**
 * The queue of GGUF downloads on the studio's one chain. Its `publish` turns an entry into an `llm.download` event (and,
 * when a file has landed, an `llm.hub {installed}`); `onDownloaded` first stores where the file came from and hands the
 * catalog the verified hash, so no one hashes it again. `onDownloaded` is not silenced by shutdown (the event is).
 */
const makeLlmQueue = ({
  bus,
  chain,
  llm,
  log,
}: Pick<LlmHubContext, 'chain' | 'llm' | 'log'> & {
  bus: Pick<EventBus, 'publish'>;
}): DownloadQueue<LlmMeta> => {
  const queue: DownloadQueue<LlmMeta> = new DownloadQueue<LlmMeta>({
    run: chain.run,
    nextOrder: chain.next,
    log,
    what: 'GGUF',
    // a repo's files are one download, whatever quant: its row, «Завантаження» and the top bar say one figure for it
    ownerOf: (meta) => meta.repo,
    onDownloaded: ({ meta }) => {
      try {
        if (meta.swapped?.sha256 !== undefined) {
          llm.origins.remove(meta.swapped.sha256);
        }
        llm.origins.put(meta.origin);
        llm.catalog.rememberHash(meta.target, meta.origin.sha256);
        log.info(
          { repo: meta.repo, path: meta.path, sha256: meta.origin.sha256 },
          'a model file was downloaded',
        );
      } catch (error) {
        log.error(
          { err: error, repo: meta.repo, path: meta.path },
          'cannot store the origin of a downloaded model file',
        );
      }
    },
    publish: (entry, state, error) => {
      const { repo, path, name, role } = entry.meta;
      const data: LlmDownloadEvent = {
        repo,
        path,
        name,
        role,
        state,
        received: entry.received,
        total: entry.total,
        percent: entry.percent,
        ...(error === undefined ? {} : { error }),
        run: queue.runOf(entry),
      };
      bus.publish({ type: 'llm.download', data });
      if (state === 'downloaded') {
        bus.publish({ type: 'llm.hub', data: { what: 'installed' } });
      }
    },
  });
  return queue;
};

/** The files of a plan that are to be fetched, as queue files: the model first, then its projector. */
const queueFiles = (
  repo: string,
  planned: Extract<LlmDownloadPlan, { kind: 'ready' }>,
  swap: HubSwap,
): QueueFile<LlmMeta>[] =>
  planned.downloads.map(({ file, source, origin, replaces }) => {
    const fileName = sourceFileName(source);
    const swapped: { sha256?: string | undefined } = {};
    return {
      key: llmKey(repo, file.path),
      meta: {
        repo,
        path: file.path,
        name: `${source.folder.slice('llm/'.length)}/${fileName}`,
        title: planned.title,
        role: file.role,
        target: join(planned.root, ...source.folder.split('/'), fileName),
        origin,
        ...(replaces === undefined ? {} : { swapped }),
      },
      source,
      root: planned.root,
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
    };
  });

/**
 * `llm.download`: plans the files (core), checks the space of the volume for all of them, then queues each as a batch of
 * its own. A file that is present or already queued answers its state and queues nothing.
 */
const makeDownload =
  (
    plan: ReturnType<typeof makePlanLlmDownload>,
    queue: DownloadQueue<LlmMeta>,
    chain: DownloadChain,
    swap: HubSwap,
  ) =>
  async (input: LlmDownloadInput): Promise<LlmDownloadResult> => {
    refuseWhenStopping(queue);
    const planned = await plan(input);
    if (planned.kind !== 'ready') {
      return { files: [...planned.files] };
    }
    await ensureSpace(
      chain.disk,
      planned.root,
      planned.downloads.map(({ source }) => ({
        folder: source.folder,
        name: sourceFileName(source),
        bytes: source.bytes,
      })),
    );
    // From here on nothing awaits until the files are queued, so two calls never queue them twice.
    refuseWhenStopping(queue);
    for (const file of queueFiles(input.repo, planned, swap)) {
      queue.enqueue([file]);
    }
    return { files: [...planned.files] };
  };

/**
 * The card's pictures: the repo's widget examples and image files, registered with the index the LoRA hub shares. They
 * come from the cached repo the card was just built from (the core use case wrote it).
 */
const withImages = (
  detail: Omit<LlmHubDetail, 'images'>,
  cached: Pick<LlmRepoRaw, 'widget' | 'siblings'> | undefined,
  thumbs: ThumbIndex,
): LlmHubDetail => ({
  ...detail,
  document: servedDoc(detail.document, thumbs),
  images:
    cached === undefined
      ? []
      : imageCandidates({
          widget: cached.widget,
          siblings: cached.siblings,
          repo: detail.repo,
          revision: detail.revision,
        }).map((candidate) => ({
          thumb: imagePath(thumbs.register(candidate.url)),
          original: candidate.url,
          ...(candidate.prompt === undefined ? {} : { prompt: candidate.prompt }),
        })),
});

/**
 * The JSON cache of the catalog under `dir`. The records and headers of the files that are installed stay when it is trimmed; the
 * first trim runs at once.
 */
const cacheOf = (dir: string, origins: Pick<LlmHubContext['llm']['origins'], 'all'>) => {
  const cache = makeLlmCacheFiles(dir, { installed: installedKeeps(origins) });
  void cache.trim();
  return cache;
};

/** The installed files, each with what pairs a projector to its quants: the origin's recorded pair and the projector picked for it. */
const installedFiles = async ({ llm, config }: Pick<LlmHubContext, 'llm' | 'config'>) =>
  (await llm.catalog.files()).map((file) => {
    const pairSha256 =
      file.sha256 === undefined ? undefined : llm.origins.byHash(file.sha256)?.pairSha256;
    const picked = config().llm.local.models[file.id]?.projector;
    return {
      ...file,
      ...(pairSha256 === undefined ? {} : { pairSha256 }),
      ...(picked === undefined ? {} : { picked }),
    };
  });

/**
 * The «LLM» catalog: core's list, detail, filler and download planner over the studio's one Hugging Face
 * client, the JSON cache under `data/cache/hub/llm`, and the installed files and origins of the runtime. A download goes
 * through the studio's one chain, is verified by the downloader against the pinned sha256, and on `downloaded` stores its
 * origin and seeds the catalog's hash, so `llm.installed` shows it with its repo at once. The filler's changes and the
 * downloads' progress go to the event stream as `llm.hub` and `llm.download`.
 */
export const buildLlmHub = (context: LlmHubContext): LlmHubRoutes => {
  const {
    config,
    dataDir,
    bus,
    log,
    gpu,
    memory,
    llm,
    client,
    thumbs,
    chain,
    swap,
    overrides = {},
  } = context;
  const cache = cacheOf(join(dataDir, 'cache', 'hub', 'llm'), llm.origins);
  // a download moved or landed: the list builds its rows again (what the fill read reaches it by repo)
  let listChanged: (repos?: readonly string[]) => void = () => undefined;
  const announced = announcing(bus, () => {
    listChanged();
  });
  const queue = makeLlmQueue({ bus: announced, chain, llm, log: log.child({ module: 'llm' }) });
  const stopping = new AbortController();
  const retry = overrides.retryMs === undefined ? {} : { retryMs: overrides.retryMs };
  const filler = makeLlmHubFiller({
    client,
    cache,
    clock: systemClock,
    timers: overrides.timers ?? systemTimers,
    onChanged: (repos) => {
      listChanged(repos);
      bus.publish({ type: 'llm.hub', data: { what: 'list' } });
    },
    ...overrides.filler,
  });
  const loader = makeLlmRepoLoader({
    client,
    cache,
    clock: systemClock,
    signal: stopping.signal,
    ...retry,
  });
  const shared = {
    client,
    cache,
    clock: systemClock,
    installed: { list: () => installedFiles(context) },
    engineBuild: llm.engineBuild,
    downloads: hubDownloadsOf(queue, llmKey),
    keySet: keySetOf(config),
  };
  const { list, facets, source, changed } = makeLlmHubList({
    ...shared,
    ...retry,
    gpu,
    memory,
    // the user's own files stand in the list as `local` rows
    models: { list: async () => (await llm.catalog.list()).models },
    fill: (repos) => {
      filler.enqueue(repos);
    },
    ...(overrides.ttlMs === undefined ? {} : { catalogTtlMs: overrides.ttlMs }),
  });
  listChanged = changed;
  const detail = makeLlmHubDetail({ ...shared, ...retry, gpu, memory, source, filler, loader });
  const plan = makePlanLlmDownload({ ...shared, source, roots: llm.roots, loader, swap });
  return {
    hubList: list,
    hubFacets: facets,
    hubDetail: async (input) =>
      withImages(await detail(input), (await cache.repo(input.repo))?.data.repo, thumbs),
    download: makeDownload(plan, queue, chain, swap),
    cancelDownload: async ({ repo, path }) => ({
      cancelled: await queue.cancelOne(llmKey(repo, path)),
    }),
    downloads: () => hubActiveOf(queue, 'llm'),
    stop: async () => {
      stopping.abort();
      await Promise.allSettled([filler.stop(), queue.stop()]);
    },
  };
};
