import { AppError, providerOfRepo } from '@onart/contracts';

import {
  assertReplaceable,
  flattenDoc,
  gatedConflict,
  isNsfw,
  modelSourceOf,
  needsKeyField,
  reasonOf,
  repoTitle,
  widgetPrompts,
  writableRoot,
} from '../../hub/index.ts';
import { CARD_README_MAX, judgeLora } from '../../loras/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { installPlan, loraFilesOf } from '../domain/files.ts';
import { kindOf } from '../domain/marks.ts';
import { deriveHubTriggers } from '../domain/triggers.ts';
import { stateOf, makeInstalledView } from './file-view.ts';
import { loadListed } from './hub-detail.ts';
import { makeRepoLoader } from './repo-loader.ts';

import type { HubListSource } from './list-source.ts';
import type { HubClient, LoraHubCache } from './ports.ts';
import type { RepoLoader } from './repo-loader.ts';
import type { HubLoraFile, InstallPlan } from '../domain/files.ts';
import type {
  Cached,
  CachedRepo,
  HubDownloads,
  HubRepoRaw,
  HubSwap,
  KeyRefused,
  KeySet,
  ModelRoots,
} from '../../hub/index.ts';
import type { HeaderRead, LoraCatalog, LoraOrigin } from '../../loras/index.ts';
import type { DownloadSource } from '../../models/index.ts';
import type { Clock } from '../../system/index.ts';
import type { HubFile, LoraDownloadInput, Manifest, ModelId, ModelSource } from '@onart/contracts';

/**
 * What a download request comes to. `present`: the file is installed already (nothing to queue). `active`: it is
 * queued or downloading. `ready`: fetch `source` into `<root>\<source.folder>` and, when it lands, store `origin`
 * (the server first checks the free space).
 */
export type LoraDownloadPlan =
  | { readonly kind: 'present'; readonly file: HubFile }
  | { readonly kind: 'active'; readonly file: HubFile }
  | {
      readonly kind: 'ready';
      readonly file: HubFile;
      /** The pinned source; a Civitai one names its `file` (its URL ends in the version id, not the name). */
      readonly source: ModelSource & Pick<DownloadSource, 'file'>;
      /** The model root the file goes under (the first one that is not read-only). */
      readonly root: string;
      readonly plan: InstallPlan;
      /** What to store when the file has landed and is verified. */
      readonly origin: LoraOrigin;
      /**
       * The catalog name of the older revision this file is to take the place of (a newer one under the same path): the server moves
       * it aside once this one is verified, through the holding folder, and puts it back if this one cannot land.
       */
      readonly replaces?: string;
    };

/** Plans `loras.download`. */
export type PlanLoraDownload = (input: LoraDownloadInput) => Promise<LoraDownloadPlan>;

/** What `makePlanLoraDownload` needs. */
export interface PlanLoraDownloadDeps {
  client: HubClient;
  cache: LoraHubCache;
  catalog: Pick<LoraCatalog, 'list'>;
  manifests: (id: ModelId) => Manifest | undefined;
  clock: Clock;
  source: Pick<HubListSource, 'cached'>;
  roots: ModelRoots;
  /** What lets a newer revision take the path of the installed one; without it such a download is refused (`outdated`). */
  swap?: HubSwap;
  downloads?: HubDownloads;
  /** Whether a source's key or token is stored: without it a gated Hugging Face repo is refused (`gated`); with it it downloads (the source may still refuse the account or the key: `denied`). A Civitai file is tried without a key. */
  keySet?: KeySet;
  /** The Civitai models that refused a download made without a key, now: such a model is refused up front (`gated`) until a Civitai key is stored. */
  refused?: KeyRefused;
  loader?: RepoLoader;
}

/** The repo and file a request names, found in the model's list and the repo's detail. */
interface Located {
  manifest: Manifest;
  listed: HubRepoRaw;
  record: Cached<CachedRepo>;
  file: HubLoraFile;
  revision: string;
}

/**
 * Finds the file: the repo must be in the model's list or one a search can list (a gated one needs a stored token) and the file one of its LoRA files.
 * @throws {AppError} `NOT_FOUND`, `CONFLICT` (`gated`, `offline`, `rate-limited`).
 */
async function locate(
  deps: PlanLoraDownloadDeps,
  loader: RepoLoader,
  input: LoraDownloadInput,
): Promise<Located> {
  const { repo: id, path } = input;
  const { manifest, listed, record } = await loadListed(deps, loader, input);
  const gated = record.data.repo.gated || listed.gated;
  if (needsKeyField({ id, gated }, deps.keySet, deps.refused?.()).keyLocked) {
    throw gatedConflict(id);
  }
  const file = loraFilesOf(record.data.repo.siblings).find((one) => one.path === path);
  const revision = record.data.repo.sha;
  if (file === undefined || revision === undefined) {
    throw new AppError('NOT_FOUND', `${id} has no LoRA file ${path}`, {
      details: { repo: id, path },
    });
  }
  return { manifest, listed, record, file, revision };
}

/**
 * The card kept beside a file: the README (as text) of the commit the file is pinned to and the widget examples; one of
 * a newer commit is not the file's card, and a README with no text keeps no card.
 */
function cardOf(
  record: Located['record'],
  revision: string,
  readmeText: string,
): LoraOrigin['card'] {
  return record.data.readme?.revision === revision && readmeText !== ''
    ? {
        readme: readmeText.slice(0, CARD_README_MAX),
        examples: widgetPrompts(record.data.repo).slice(0, 3),
      }
    : undefined;
}

/** What the catalog stores for the file once it has landed: where it came from and the words and marks learnt then. */
function originOf(id: string, found: Located, now: number): LoraOrigin {
  const { listed, record, file, revision } = found;
  const { repo } = record.data;
  const readmeText = flattenDoc(record.data.readme?.doc ?? []);
  const triggers = deriveHubTriggers({
    instancePrompt: repo.instancePrompt,
    readme: readmeText,
    widgetPrompts: widgetPrompts(repo),
  });
  const license = repo.license ?? listed.license;
  const card = cardOf(record, revision, readmeText);
  return {
    sha256: file.sha256,
    repo: id,
    revision,
    path: file.path,
    label: repoTitle(repo),
    triggerWords: triggers.words,
    triggerSource: triggers.source,
    ...(license === undefined ? {} : { license }),
    nsfw: isNsfw(repo.tags.length > 0 ? repo.tags : listed.tags),
    kind: kindOf(repo.pipelineTag ?? listed.pipelineTag),
    downloadedAt: now,
    ...(card === undefined ? {} : { card }),
  };
}

/**
 * Builds the planner of `loras.download`. In order: the repo must be in the model's list and the file one of its
 * LoRA files, and not gated without a stored token; a file already installed or already in the queue answers as such; the header is read now if
 * it was not (a verdict of «does not fit» is a guess from tensor names, so the file is offered anyway); the path must be one Windows can save; the source must pass
 * `ModelSourceSchema`; the first writable root is taken. The server does the space check.
 * @throws {AppError} `NOT_FOUND`, `CONFLICT` with `details.reason` `gated` | `denied` (a token is stored and Hugging Face refuses the account) | `outdated` (another revision of the file is installed under the same path and the studio may not move it aside) | `active-llm` | `busy` | `path` | `no-model-root` | `offline` | `rate-limited`.
 */
export function makePlanLoraDownload(deps: PlanLoraDownloadDeps): PlanLoraDownload {
  const loader =
    deps.loader ?? makeRepoLoader({ client: deps.client, cache: deps.cache, clock: deps.clock });

  return async (input) => {
    const found = await locate(deps, loader, input);
    const { file, manifest } = found;
    const id = input.repo;
    const view = makeInstalledView(await deps.catalog.list());
    const before = stateOf({ repo: id, file }, view, deps.downloads);
    const shown = (state: HubFile['state'], compatibility: HubFile['compatibility']): HubFile => ({
      path: file.path,
      bytes: file.bytes,
      sha256: file.sha256,
      compatibility,
      state,
    });
    if (before.state !== 'missing') {
      return {
        kind: before.state === 'present' ? 'present' : 'active',
        file: shown(before, 'unchecked'),
      };
    }

    const installed = view.outdatedOf(id, file);
    if (installed !== undefined) {
      await assertReplaceable(deps.swap, id, file.path, installed);
    }

    // a Civitai file is not read before it is downloaded (its address needs the key): the catalog judges its header once it has landed
    const compatibility =
      providerOfRepo(id) === 'civitai'
        ? 'unchecked'
        : judgeLora(await readHeader(loader, { id, revision: found.revision, ...file }), manifest)
            .compatibility;
    const plan = installPlan(id, file.path);
    const pinned = modelSourceOf(id, found.revision, file, plan.folder);
    const source = providerOfRepo(id) === 'civitai' ? { ...pinned, file: plan.name } : pinned;
    const root = writableRoot(deps.roots, id, file.path);
    return {
      kind: 'ready',
      file: shown({ state: 'queued' }, compatibility),
      source,
      root,
      plan,
      origin: originOf(id, found, deps.clock.now().getTime()),
      ...(installed === undefined ? {} : { replaces: installed }),
    };
  };
}

/** The file's header: the cache's, else read now. A network stop becomes the `CONFLICT` a caller can act on. */
async function readHeader(
  loader: RepoLoader,
  input: { id: string; revision: string; path: string; sha256: string },
): Promise<HeaderRead> {
  try {
    return await loader.header(input);
  } catch (error) {
    const reason = reasonOf(error);
    if (reason === 'offline' || reason === 'rate-limited') {
      throw conflictRefusal(
        reason,
        `Hugging Face is not available for ${input.id}: ${reason}`,
        { repo: input.id, path: input.path },
        error,
      );
    }
    if (reason === 'gated') {
      throw gatedConflict(input.id, error);
    }
    throw error;
  }
}
