import { AppError } from '@onart/contracts';

import {
  assertReplaceable,
  gatedConflict,
  modelSourceOf,
  needsKeyField,
  repoName,
  writableRoot,
} from '../../hub/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { classifyGguf, installPlan } from '../domain/files.ts';
import { pickProjector } from '../domain/quants.ts';
import { makeLlmInstalledView } from './installed-view.ts';
import { queuedStateOf } from './queued-state.ts';
import { makeLlmRepoLoader } from './repo-loader.ts';

import type { LlmInstalledView } from './installed-view.ts';
import type { LlmListSource } from './list-source.ts';
import type { LlmHubCache, LlmHubClient, LlmInstalledSource } from './ports.ts';
import type { LlmRepoLoader } from './repo-loader.ts';
import type { GgufEntry } from '../domain/files.ts';
import type { LlmOrigin } from '../../llm-runtime/index.ts';
import type { HubDownloads, HubSwap, KeySet, ModelRoots } from '../../hub/index.ts';
import type { Clock } from '../../system/index.ts';
import type { LlmDownloadInput, LlmHubFile, ModelSource } from '@onart/contracts';
import type { HubFileRef } from './installed-view.ts';

/** One file the server is to fetch: where from, what to check, and what to remember when it has landed. */
export interface LlmPlannedDownload {
  /** The file as the answer of `llm.download` shows it (state `queued`). */
  readonly file: LlmHubFile;
  /** The pinned URL, size, sha256 and the folder under {@link LlmDownloadPlan} `root`: `llm/hf/<owner>/<repo>[/<dirs>]`. */
  readonly source: ModelSource;
  /** What the origin store keeps once the file is verified. A model's origin names its projector (`pairSha256`). */
  readonly origin: LlmOrigin;
  /**
   * The installed id of the older revision this file is to take the place of (a newer one under the same path): the server moves
   * it aside once this one is verified, through the holding folder, and puts it back if this one cannot land.
   */
  readonly replaces?: string;
}

/**
 * What a download request comes to. `present`: the quant is installed already (nothing to queue). `active`: it is queued
 * or downloading. `ready`: fetch `downloads` (every part of the quant that is not here, then its projector when the repo has one and none is on
 * this PC yet) into `<root>\<source.folder>`; the server first checks the free space for all of them.
 */
export type LlmDownloadPlan =
  | { readonly kind: 'present'; readonly files: readonly LlmHubFile[] }
  | { readonly kind: 'active'; readonly files: readonly LlmHubFile[] }
  | {
      readonly kind: 'ready';
      readonly files: readonly LlmHubFile[];
      readonly downloads: readonly LlmPlannedDownload[];
      /** The model root the files go under (the first one that is not read-only). */
      readonly root: string;
      /** The name the catalog row of the repo shows: what the downloads list names these files by. */
      readonly title: string;
    };

/** Plans `llm.download`. */
export type PlanLlmDownload = (input: LlmDownloadInput) => Promise<LlmDownloadPlan>;

/** What `makePlanLlmDownload` needs. */
export interface PlanLlmDownloadDeps {
  client: LlmHubClient;
  cache: LlmHubCache;
  clock: Clock;
  installed: LlmInstalledSource;
  /** The lists, to find the repo the catalog or a recent search showed. */
  source: Pick<LlmListSource, 'find'>;
  roots: ModelRoots;
  /** What lets a newer revision take the path of the installed one; without it such a download is refused (`outdated`). */
  swap?: HubSwap;
  downloads?: HubDownloads;
  /** Whether a source's token is stored: without it a gated repo is refused (`gated`); with it it downloads (the download itself stops as `denied` when Hugging Face refuses the account). */
  keySet?: KeySet;
  loader?: LlmRepoLoader;
}

/** The located file with the facts of the repo it belongs to: a quant (with the projector to pair), or a projector asked for by itself. */
type Located =
  | {
      readonly kind: 'quant';
      readonly model: GgufEntry;
      readonly projector: GgufEntry | undefined;
      readonly revision: string;
    }
  | { readonly kind: 'projector'; readonly file: GgufEntry; readonly revision: string };

/**
 * Finds the file: the repo must be one the catalog or a recent search showed (a gated one needs a stored token), and the file one of its
 * quants (a split quant is one, found by any of its parts, and refused when a part is not offered) or one of its projectors, which
 * is fetched by itself (a draft head or an importance matrix is not offered).
 * @throws {AppError} `NOT_FOUND`, `CONFLICT` (`gated`, `split`, `offline`, `rate-limited`).
 */
async function locate(
  deps: PlanLlmDownloadDeps,
  loader: LlmRepoLoader,
  { repo: id, path }: LlmDownloadInput,
): Promise<Located> {
  const listed = await deps.source.find(id);
  if (listed === undefined) {
    throw new AppError('NOT_FOUND', `No GGUF repo ${id} in the list`, { details: { repo: id } });
  }
  const { record } = await loader.load(id, listed);
  if (needsKeyField({ id, gated: listed.gated || record.data.repo.gated }, deps.keySet).keyLocked) {
    throw gatedConflict(id);
  }
  const revision = record.data.repo.sha;
  const files = classifyGguf(record.data.repo.siblings);
  const model = files.models.find(
    (one) => one.path === path || one.parts?.some((part) => part.path === path),
  );
  const alone = files.projectors.find((one) => one.path === path && one.split !== true);
  if (model === undefined && alone !== undefined && revision !== undefined) {
    return { kind: 'projector', file: alone, revision };
  }
  if (model === undefined || revision === undefined) {
    throw new AppError('NOT_FOUND', `${id} has no model file ${path}`, {
      details: { repo: id, path },
    });
  }
  if (model.split === true) {
    throw conflictRefusal(
      'split',
      `${path} of ${id} is split into several files and one of them is not offered`,
      {
        repo: id,
        path,
      },
    );
  }
  return {
    kind: 'quant',
    model,
    projector: pickProjector(files.projectors.filter((one) => one.split !== true)),
    revision,
  };
}

const shown = (file: GgufEntry, state: LlmHubFile['state']): LlmHubFile => ({
  path: file.path,
  label: file.label,
  role: file.role,
  bytes: file.bytes,
  sha256: file.sha256,
  state,
});

/** The projector to queue beside the quant, or `undefined` when the repo has none or one is on this PC already. */
function projectorToQueue(input: {
  id: string;
  projector: GgufEntry | undefined;
  view: LlmInstalledView;
  downloads: HubDownloads | undefined;
  dir: string;
}): GgufEntry | undefined {
  const { id, projector, view, downloads, dir } = input;
  if (
    projector === undefined ||
    view.nameOf(id, projector) !== undefined ||
    view.hasProjectorIn(dir) ||
    downloads?.stateOf(id, projector.path) !== undefined ||
    view.outdatedOf(id, projector) !== undefined
  ) {
    return undefined;
  }
  return projector;
}

/** The planned download of one file of the repo: its pinned source and the origin the store keeps once it has landed. */
function plannedFile(input: {
  id: string;
  revision: string;
  file: Pick<GgufEntry, 'path' | 'label' | 'role' | 'bytes' | 'sha256'>;
  role: LlmOrigin['role'];
  quant: string;
  pair?: GgufEntry | undefined;
  replaces?: string | undefined;
}): LlmPlannedDownload {
  const { id, revision, file, role, quant, pair, replaces } = input;
  return {
    file: shown(file, { state: 'queued' }),
    source: modelSourceOf(id, revision, file, installPlan(id, file.path).folder),
    origin: {
      sha256: file.sha256,
      repo: id,
      revision,
      path: file.path,
      role,
      quant,
      ...(pair === undefined ? {} : { pairSha256: pair.sha256 }),
    },
    ...(replaces === undefined ? {} : { replaces }),
  };
}

/**
 * The files to fetch for a quant: each part of it that is not on this PC (a newer revision of a part is fetched too, to take the
 * old one's place), then its projector when one is to be queued. The first part carries the pairing with the projector.
 */
function plannedDownloads(input: {
  id: string;
  revision: string;
  model: GgufEntry;
  /** The parts of the quant that are not on this PC. */
  missing: readonly HubFileRef[];
  view: LlmInstalledView;
  /** The projector to queue, if any. */
  projector: GgufEntry | undefined;
  /** The projector the model is paired with: the queued one, or one already on this PC. */
  pair: GgufEntry | undefined;
}): LlmPlannedDownload[] {
  const { id, revision, model, missing, view, projector, pair } = input;
  const downloads = missing.map((part) =>
    plannedFile({
      id,
      revision,
      file: { ...model, ...part },
      role: 'model',
      quant: model.label,
      pair: part.path === model.path ? pair : undefined,
      replaces: view.outdatedOf(id, part),
    }),
  );
  if (projector !== undefined) {
    downloads.push(plannedFile({ id, revision, file: projector, role: 'projector', quant: '' }));
  }
  return downloads;
}

/**
 * A projector asked for by itself: installed or queued already, or fetched alone (its origin says `projector`, pairing nothing, so the
 * model that runs it is the one whose settings name it).
 */
function planProjector(
  deps: PlanLlmDownloadDeps,
  view: LlmInstalledView,
  input: { id: string; revision: string; file: GgufEntry },
): LlmDownloadPlan {
  const { id, revision, file } = input;
  const present = view.nameOf(id, file);
  if (present !== undefined) {
    return {
      kind: 'present',
      files: [
        shown(file, {
          state: 'present',
          name: present,
          ...(view.isByHand(present) ? { byHand: true as const } : {}),
        }),
      ],
    };
  }
  const queued = queuedStateOf(deps.downloads, id, file);
  if (queued !== undefined) {
    return { kind: 'active', files: [shown(file, queued)] };
  }
  const download = plannedFile({ id, revision, file, role: 'projector', quant: '' });
  return {
    kind: 'ready',
    files: [download.file],
    downloads: [download],
    root: writableRoot(deps.roots, id, file.path),
    title: repoName(id),
  };
}

/**
 * Builds the planner of `llm.download`. In order: the repo must be one the catalog showed, and
 * the file one of its quants, not split; a quant already installed or in the queue answers as such; another revision
 * under the same path is refused; the path must be one Windows can save; every source must pass `ModelSourceSchema`; the
 * first writable root is taken. The projector is queued with the first quant of a repo, and a projector may be asked for by itself.
 * The server does the space check.
 * @throws {AppError} `NOT_FOUND`, `CONFLICT` with `details.reason` `gated` | `split` | `outdated` (another revision of
 * the file is installed under the same path; `details.installed` names it) | `path` | `no-model-root` | `offline` |
 * `rate-limited`.
 */
export function makePlanLlmDownload(deps: PlanLlmDownloadDeps): PlanLlmDownload {
  const loader =
    deps.loader ??
    makeLlmRepoLoader({
      client: deps.client,
      cache: deps.cache,
      clock: deps.clock,
    });

  return async (input) => {
    const id = input.repo;
    const found = await locate(deps, loader, input);
    const view = makeLlmInstalledView(await deps.installed.list());
    if (found.kind === 'projector') {
      return planProjector(deps, view, { id, revision: found.revision, file: found.file });
    }
    const { model, revision } = found;

    const present = view.nameOf(id, model);
    if (present !== undefined) {
      return {
        kind: 'present',
        files: [
          shown(model, {
            state: 'present',
            name: present,
            ...(view.isByHand(present) ? { byHand: true as const } : {}),
          }),
        ],
      };
    }
    const queued = queuedStateOf(deps.downloads, id, model);
    if (queued !== undefined) {
      return { kind: 'active', files: [shown(model, queued)] };
    }
    const missing = view.missingOf(id, model);
    for (const part of missing) {
      const installed = view.outdatedOf(id, part);
      if (installed !== undefined) {
        await assertReplaceable(deps.swap, id, part.path, installed);
      }
    }

    const plan = installPlan(id, model.path);
    const root = writableRoot(deps.roots, id, model.path);
    const projector = projectorToQueue({
      id,
      projector: found.projector,
      view,
      downloads: deps.downloads,
      dir: plan.dir,
    });
    const pair =
      found.projector !== undefined && view.nameOf(id, found.projector) !== undefined
        ? found.projector
        : projector;
    const downloads = plannedDownloads({ id, revision, model, missing, view, projector, pair });
    return {
      kind: 'ready',
      files: [
        shown(model, { state: 'queued' }),
        ...downloads.filter((one) => one.file.role === 'projector').map((one) => one.file),
      ],
      downloads,
      root,
      title: repoName(id),
    };
  };
}
