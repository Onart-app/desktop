import { ManifestLorasSchema } from '@onart/contracts';

import { makeLoraCatalog } from '../loras/index.ts';
import {
  fakeSibling,
  makeFakeImageResizer,
  makeFakeOwnerClient,
  makeHubTime,
  makeMemoryHubDownloads,
  makeMemoryHubImages,
  makeMemoryOwnerCache,
} from '../hub/testing/index.ts';
import { makeHubImage, makeKeyRefusals, makeThumbIndex } from '../hub/index.ts';
import {
  detailedRepo,
  listedRepo,
  makeFakeCivitaiClient,
  makeFakeHubClient,
  makeMemoryLoraHubCache,
} from '../lora-hub/testing/index.ts';
import {
  makeHubDetail,
  makeHubFiller,
  makeHubList,
  makePlanLoraDownload,
  makeRepoLoader,
  withCivitai,
} from '../lora-hub/index.ts';
import {
  FAKE_LORAS,
  makeMemoryLoraFiles,
  makeMemoryLoraHashCache,
  makeMemoryLoraOrigins,
  makeMemoryLoraTriggers,
  qwenLikeHeader,
} from '../loras/testing/index.ts';
import { makeFakeAdapter } from '../generation/testing/index.ts';

import type { HubRepoRaw } from '../hub/index.ts';
import type { ModelId, SourceKeyName } from '@onart/contracts';

/** The fake model of the hub world, its HF base model, and its writable model root. */
export const HUB_MODEL: ModelId = 'fake-model';
export const HUB_BASE = 'fake/base-model';
export const HUB_ROOT = 'C:\\Models';

/** A header a model of the hub world takes, and one for a bigger sibling architecture it refuses. */
export const FITTING_HEADER = qwenLikeHeader();
export const OTHER_HEADER = qwenLikeHeader({ blocks: 60, inDim: 3072 });

/** What `makeHubWorld` can set up. */
export interface HubWorldOptions {
  /** More base models for the fake model (the first is {@link HUB_BASE}). */
  extraBases?: string[];
  ttlMs?: number;
  retryMs?: number;
  headerCap?: number;
  /** The model roots; default one writable {@link HUB_ROOT}. */
  roots?: { path: string; readOnly: boolean }[];
  /** Forward the list's fill requests to the filler (default: only record them in `filled`). */
  autoFill?: boolean;
  /** The adapter's `loras.hub`; `false` makes the model take LoRAs but have no hub. */
  hub?: boolean;
  /** A Hugging Face token is stored: a gated repo is an ordinary row and its download goes on. */
  tokenSet?: boolean;
  /** The Civitai base names of the fake model's family (the manifest's `loras.hub.civitaiBases`); absent: the family has none and no Civitai row is listed. */
  civitaiBases?: string[];
  /** A Civitai key is stored from the start (the world's `stored.civitai` stores or forgets it later): Civitai refusals are then the key's. */
  civitaiKey?: boolean;
}

/** A repo the world should serve. */
export interface SeedRepo {
  id: string;
  files?: { path: string; bytes?: number; header?: unknown }[];
  /** Fields of the list answer. */
  listed?: Partial<HubRepoRaw>;
  /** Fields of the repo answer. */
  detailed?: Partial<HubRepoRaw>;
  readme?: string;
  /** Which base's list holds it; default the first. */
  base?: string;
  /** The search text whose answer holds it instead of a base's list. */
  search?: string;
}

/** The fakes under the hub: a fake model with a hub, a scripted HF client, memory caches, a clock and timers. */
function makeFakes(options: HubWorldOptions) {
  const files = makeMemoryLoraFiles();
  const origins = makeMemoryLoraOrigins();
  const bases = [HUB_BASE, ...(options.extraBases ?? [])];
  const adapter = makeFakeAdapter(
    ManifestLorasSchema.parse({
      ...FAKE_LORAS,
      ...(options.hub === false
        ? {}
        : {
            hub: {
              baseModels: bases,
              ...(options.civitaiBases === undefined ? {} : { civitaiBases: options.civitaiBases }),
            },
          }),
    }),
  );
  return {
    ...makeHubTime('2026-10-18T10:00:00.000Z'),
    client: makeFakeHubClient(),
    civitai: makeFakeCivitaiClient(),
    cache: makeMemoryLoraHubCache(),
    images: makeMemoryHubImages(),
    index: makeThumbIndex(),
    downloads: makeMemoryHubDownloads(),
    files,
    origins,
    bases,
    adapter,
    manifests: (id: string) => (id === adapter.manifest.id ? adapter.manifest : undefined),
    catalog: makeLoraCatalog({
      files,
      hashes: makeMemoryLoraHashCache(),
      triggers: makeMemoryLoraTriggers(),
      origins,
      folders: () => [`${HUB_ROOT}\\loras`],
    }),
  };
}

/** The use cases wired over the fakes, with recorders of what the list asked the filler for and what changed. */
function makeUseCases(fakes: ReturnType<typeof makeFakes>, options: HubWorldOptions) {
  const { clock, timers, cache, images, index, downloads, catalog, manifests } = fakes;
  // the use cases see Hugging Face and Civitai as one client (the server's wiring); a test scripts each fake apart
  const client = withCivitai(fakes.client, fakes.civitai);
  const retryMs = options.retryMs ?? 60_000;
  const headerCap = options.headerCap === undefined ? {} : { headerCap: options.headerCap };
  const filled: string[][] = [];
  const changed: ModelId[] = [];
  // the filler is built before the list it changes the rows of
  let bumpList: (repos?: readonly string[]) => void = () => undefined;
  const filler = makeHubFiller({
    client,
    cache,
    clock,
    timers,
    onChanged: (model, repos) => {
      changed.push(model);
      bumpList(repos);
    },
    offlineMs: retryMs,
    ...headerCap,
  });
  // the keys stored now: a test stores or forgets one while the use cases run
  const stored: Record<SourceKeyName, boolean> = {
    civitai: options.civitaiKey === true,
    huggingface: options.tokenSet === true,
  };
  const refusals = makeKeyRefusals((source) => stored[source]);
  const common = {
    client,
    cache,
    catalog,
    manifests,
    clock,
    thumbs: index,
    downloads,
    keySet: (source: SourceKeyName) => stored[source],
    refused: refusals.ids,
  };
  const hub = makeHubList({
    ...common,
    ...(options.ttlMs === undefined ? {} : { ttlMs: options.ttlMs }),
    retryMs,
    ...headerCap,
    fill: (model, repos) => {
      filled.push(repos.map((repo) => repo.id));
      if (options.autoFill === true) {
        filler.enqueue(model, repos);
      }
    },
  });
  bumpList = hub.changed;
  const loader = makeRepoLoader({ client, cache, clock, retryMs });
  const resizer = makeFakeImageResizer(images);
  return {
    stored,
    refusals,
    filled,
    changed,
    filler,
    loader,
    resizer,
    list: hub.list,
    facets: hub.facets,
    listChanged: hub.changed,
    source: hub.source,
    detail: makeHubDetail({ ...common, source: hub.source, filler, loader, ...headerCap }),
    plan: makePlanLoraDownload({
      ...common,
      source: hub.source,
      roots: () => options.roots ?? [{ path: HUB_ROOT, readOnly: false }],
      loader,
    }),
    image: makeHubImage({
      client: { ...client, ...makeFakeOwnerClient() },
      images,
      resizer,
      index,
      ownerCache: makeMemoryOwnerCache(),
      clock,
    }),
  };
}

/**
 * The lora-hub use cases over fakes, with the catalog of the loras module under them: one fake model that
 * takes LoRAs and has a hub, a scripted Hugging Face client, memory caches, a fixed clock and manual timers.
 */
export function makeHubWorld(options: HubWorldOptions = {}) {
  const fakes = makeFakes(options);
  const { client, files, catalog } = fakes;
  return {
    ...fakes,
    ...makeUseCases(fakes, options),
    /** Serves a repo: its list entry, its repo answer, its README and its files' headers. */
    seed: (repo: SeedRepo): HubRepoRaw => {
      const seeded = repo.files ?? [{ path: 'lora.safetensors' }];
      const siblings = seeded.map((file) => fakeSibling(repo.id, file.path, file.bytes));
      const detailed = detailedRepo(repo.id, { siblings, ...repo.detailed });
      const base = repo.base ?? HUB_BASE;
      const listed = listedRepo(repo.id, {
        siblings: siblings.map((one) => ({ path: one.path })),
        ...repo.listed,
      });
      if (repo.search === undefined) {
        client.content.lists[base] = [...(client.content.lists[base] ?? []), listed];
      } else {
        client.content.searches[repo.search] = [
          ...(client.content.searches[repo.search] ?? []),
          listed,
        ];
      }
      client.content.repos[repo.id] = detailed;
      if (repo.readme !== undefined) {
        client.content.readmes[repo.id] = repo.readme;
      }
      for (const file of seeded) {
        client.content.headers[`${repo.id}:${file.path}`] =
          'header' in file ? file.header : FITTING_HEADER;
      }
      return detailed;
    },
    /** Puts a LoRA file in the catalog's folder, with the hash the hub knows it by. */
    install: (catalogName: string, sha256: string, sizeBytes = 1_000): void => {
      const path = `${HUB_ROOT}\\loras\\${catalogName}`;
      files.put(path, { header: FITTING_HEADER, content: 'x', sizeBytes });
      catalog.rememberHash(path, sha256);
    },
  };
}
