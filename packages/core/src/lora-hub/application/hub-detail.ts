import { AppError, providerOfRepo } from '@onart/contracts';

import {
  cardImages,
  flattenDoc,
  isNsfw,
  licenseClassField,
  licenseLinkOf,
  mapLimit,
  needsKeyField,
  reasonOf,
  repoTitle,
  repoUrl,
  servedDoc,
  timestampOf,
  widgetPrompts,
} from '../../hub/index.ts';
import { baseField } from '../domain/civitai.ts';
import { loraFilesOf } from '../domain/files.ts';
import { kindOf } from '../domain/marks.ts';
import { deriveHubTriggers } from '../domain/triggers.ts';
import { cachedHeaders, hubFilesOf, makeInstalledView } from './file-view.ts';
import { hubBasesOf } from './hub-list.ts';
import { makeRepoLoader } from './repo-loader.ts';

import type { LoraHubFiller } from './hub-filler.ts';
import type { HubListSource } from './list-source.ts';
import type { HubClient, LoraHubCache } from './ports.ts';
import type { LoadedRepo, RepoLoader } from './repo-loader.ts';
import type { HubLoraFile } from '../domain/files.ts';
import type {
  Cached,
  CachedRepo,
  HubDownloads,
  HubRepoRaw,
  KeyRefused,
  KeySet,
  ThumbIndex,
} from '../../hub/index.ts';
import type { HeaderRead, LoraCatalog } from '../../loras/index.ts';
import type { Clock } from '../../system/index.ts';
import type {
  HubDetail,
  HubDetailInput,
  HubFetchState,
  HubFile,
  Manifest,
  ModelId,
} from '@onart/contracts';

/** Answers `loras.hubDetail`. */
export type HubDetailUseCase = (input: HubDetailInput) => Promise<HubDetail>;

/** What `makeHubDetail` needs. */
export interface HubDetailDeps {
  client: HubClient;
  cache: LoraHubCache;
  catalog: Pick<LoraCatalog, 'list'>;
  manifests: (id: ModelId) => Manifest | undefined;
  clock: Clock;
  thumbs: ThumbIndex;
  /** The lists, to find the repo in the model's own list (the cache only, no network). */
  source: Pick<HubListSource, 'cached'>;
  downloads?: HubDownloads;
  /** Whether a source's key or token is stored: without it a gated Hugging Face repo's page carries `needsKey`. */
  keySet?: KeySet;
  /** The Civitai models that refused a download made without a key, now: their page carries `needsKey`. */
  refused?: KeyRefused;
  /** The background filler, which gets the files whose headers this call left unread. */
  filler?: Pick<LoraHubFiller, 'enqueue'>;
  /** The loader to share with the other use cases; one is made when omitted. */
  loader?: RepoLoader;
  /** Headers awaited before answering; 12 files, 4 at a time. */
  headerCap?: number;
  headerConcurrency?: number;
  retryMs?: number;
}

/** Finds `repo` in the cached lists of the model's bases; `undefined` when none holds it. */
async function findListed(
  source: Pick<HubListSource, 'cached'>,
  bases: readonly string[],
  repo: string,
): Promise<HubRepoRaw | undefined> {
  for (const base of bases) {
    const found = (await source.cached(base)).find((one) => one.id === repo);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/** The tag of every repo a wide search can list (its `filter=lora`). */
const LORA_TAG = 'lora';

/**
 * The detail of a repo no list of the model holds: one a search can list, read from Hugging Face.
 * @throws {AppError} `NOT_FOUND` when Hugging Face has no such repo or it is no LoRA, `CONFLICT` as {@link RepoLoader.load}.
 */
async function loadSearched(loader: RepoLoader, id: string, model: ModelId): Promise<LoadedRepo> {
  const noLora = new AppError('NOT_FOUND', `No LoRA repo ${id} for ${model}`, {
    details: { model, repo: id },
  });
  const loaded = await loader.load(id, {}).catch((error: unknown) => {
    throw error instanceof AppError && reasonOf(error) === 'http' && error.details?.status === 404
      ? noLora
      : error;
  });
  const { repo } = loaded.record.data;
  if (!repo.tags.includes(LORA_TAG)) {
    throw noLora;
  }
  return loaded;
}

/** The repo of a model's list with its detail and README loaded. */
export interface LoadedListed {
  readonly manifest: Manifest;
  /** The list's entry. */
  readonly listed: HubRepoRaw;
  readonly loaded: LoadedRepo;
  /** The loaded detail with the README of its commit. */
  readonly record: Cached<CachedRepo>;
}

/**
 * Finds `id` in the model's list, else reads it from Hugging Face as a repo a search can list (so a card opened from a search holds
 * across a restart and past the search's cache), and loads its detail and README (a gated repo's too: its page says it needs a token).
 * @throws {AppError} `NOT_FOUND` (no such repo, or one that is no LoRA), `CONFLICT` (`details.reason`
 * `gated` | `offline` | `rate-limited`) when nothing is cached and Hugging Face cannot be reached.
 */
export async function loadListed(
  deps: Pick<HubDetailDeps, 'manifests' | 'source'>,
  loader: RepoLoader,
  { model, repo: id }: { model: ModelId; repo: string },
): Promise<LoadedListed> {
  const { manifest, bases } = hubBasesOf(deps.manifests, model);
  // a Civitai model is in no Hugging Face list: its page is read from Civitai (a list item is the same repo)
  const found =
    providerOfRepo(id) === 'civitai' ? undefined : await findListed(deps.source, bases, id);
  const loaded = await (found === undefined
    ? loadSearched(loader, id, model)
    : loader.load(id, found));
  const listed = found ?? loaded.record.data.repo;
  return { manifest, listed, loaded, record: await loader.withReadme(id, loaded.record) };
}

/** Reads the headers of the first `cap` files that have none cached, `concurrency` at a time; a failed read leaves the file unchecked. */
async function readMissingHeaders(
  loader: RepoLoader,
  input: {
    id: string;
    revision: string;
    files: readonly HubLoraFile[];
    headers: Map<string, HeaderRead>;
  },
  limits: { cap: number; concurrency: number },
): Promise<void> {
  const { id, revision, files, headers } = input;
  const missing = files.filter((file) => !headers.has(file.sha256)).slice(0, limits.cap);
  const read = await mapLimit(missing, limits.concurrency, async (file) => {
    try {
      return [
        file.sha256,
        await loader.header({ id, revision, path: file.path, sha256: file.sha256 }),
      ] as const;
    } catch {
      return undefined;
    }
  });
  for (const pair of read) {
    if (pair !== undefined) {
      headers.set(pair[0], pair[1]);
    }
  }
}

/** What the answer is made from, once everything is fetched. */
interface DetailSource {
  id: string;
  /** The list's entry: the marks the repo call may not repeat. */
  listed: HubRepoRaw;
  record: Cached<CachedRepo>;
  revision: string;
  files: HubFile[];
  installed: boolean;
  fetch: HubFetchState;
  thumbs: ThumbIndex;
  keySet: KeySet | undefined;
  refused: readonly string[];
}

/** An ISO date from the repo call, else from the list's entry; absent when neither is a date. */
const dateOf = (key: 'createdAt' | 'lastModified', repo: HubRepoRaw, listed: HubRepoRaw) => {
  const stamp = timestampOf(repo[key] ?? listed[key]);
  return stamp === undefined ? {} : { [key]: stamp };
};

/** The dates, license and marks of a repo: from the repo call, else from the list's entry. */
function marksOf(
  repo: HubRepoRaw,
  listed: HubRepoRaw,
  keySet: KeySet | undefined,
  refused: readonly string[],
): Omit<HubDetail, keyof DetailBody> {
  const license = repo.license ?? listed.license;
  return {
    ...dateOf('createdAt', repo, listed),
    ...dateOf('lastModified', repo, listed),
    provider: providerOfRepo(repo.id),
    ...baseField(repo.siblings.length > 0 ? repo : listed),
    kind: kindOf(repo.pipelineTag ?? listed.pipelineTag),
    nsfw: isNsfw(repo.tags.length > 0 ? repo.tags : listed.tags),
    ...(license === undefined ? {} : { license }),
    ...licenseClassField(license),
    ...licenseLinkOf(repo.licenseLink),
    ...needsKeyField({ id: repo.id, gated: repo.gated || listed.gated }, keySet, refused),
  };
}

/** The fields of the answer that come from the assembled pieces rather than from the repo's own marks. */
type DetailBody = Pick<
  HubDetail,
  | 'repo'
  | 'author'
  | 'name'
  | 'likes'
  | 'downloads'
  | 'thumb'
  | 'fileCount'
  | 'files'
  | 'installed'
  | 'revision'
  | 'url'
  | 'readme'
  | 'document'
  | 'images'
  | 'triggerWords'
  | 'triggerSource'
  | 'fetch'
>;

/** The answer of `loras.hubDetail`, assembled from the fetched pieces. */
function detailOf(source: DetailSource): HubDetail {
  const { id, listed, record } = source;
  const { repo } = record.data;
  const doc = record.data.readme?.doc ?? [];
  const readmeText = flattenDoc(doc);
  const triggers = deriveHubTriggers({
    instancePrompt: repo.instancePrompt,
    readme: readmeText,
    widgetPrompts: widgetPrompts(repo),
  });
  const images = cardImages({ id, repo, revision: source.revision, thumbs: source.thumbs });
  return {
    repo: id,
    author: repo.author,
    name: repoTitle(repo),
    likes: repo.likes,
    downloads: repo.downloads,
    ...marksOf(repo, listed, source.keySet, source.refused),
    ...(images[0] === undefined ? {} : { thumb: images[0].thumb }),
    fileCount: source.files.length,
    files: source.files,
    installed: source.installed,
    revision: source.revision,
    url: repoUrl(id),
    readme: readmeText,
    document: servedDoc(doc, source.thumbs),
    images,
    triggerWords: triggers.words,
    triggerSource: triggers.source,
    fetch: source.fetch,
  };
}

/**
 * Builds `loras.hubDetail`. It answers from the cache when it can and fetches the rest: the repo's detail
 * (sizes, hashes, commit), its README once per commit, the headers of up to 12 unchecked files (four at a time). The
 * rest of the headers go to the filler. Trigger words come from the card, then the README, then the widget examples.
 * @throws {AppError} `NOT_FOUND` (not in the model's list, or the model has no list), `CONFLICT` (`details.reason`
 * `offline` | `rate-limited` | `gated`) when nothing is cached and Hugging Face cannot be reached.
 */
export function makeHubDetail(deps: HubDetailDeps): HubDetailUseCase {
  const loader =
    deps.loader ??
    makeRepoLoader({
      client: deps.client,
      cache: deps.cache,
      clock: deps.clock,
      retryMs: deps.retryMs ?? 60_000,
    });
  const limits = { cap: deps.headerCap ?? 12, concurrency: deps.headerConcurrency ?? 4 };

  return async (input) => {
    const { model, repo: id } = input;
    const { manifest, listed, loaded, record } = await loadListed(deps, loader, input);
    const { repo } = record.data;
    if (repo.sha === undefined) {
      throw new AppError('INTERNAL', `Hugging Face gave no commit for ${id}`, {
        details: { repo: id },
      });
    }
    // a Civitai file is not read before it is downloaded: its address needs the key
    const files = providerOfRepo(id) === 'civitai' ? [] : loraFilesOf(repo.siblings);
    const headers = await cachedHeaders(deps.cache, files);
    await readMissingHeaders(loader, { id, revision: repo.sha, files, headers }, limits);
    if (files.some((file) => !headers.has(file.sha256))) {
      deps.filler?.enqueue(model, [repo], { keep: true });
    }
    const view = makeInstalledView(await deps.catalog.list());
    const hubFiles = hubFilesOf({ repo, manifest, headers, view, downloads: deps.downloads });
    return detailOf({
      id,
      listed,
      record,
      revision: repo.sha,
      files: hubFiles,
      installed: hubFiles.some((file) => file.state.state === 'present') || view.hasRepo(id),
      fetch: loaded.fetch,
      thumbs: deps.thumbs,
      keySet: deps.keySet,
      refused: deps.refused?.() ?? [],
    });
  };
}
