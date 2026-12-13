import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { AppError, isUrlVariant, variantSource } from '@onart/contracts';
import { conflictRefusal, diffusionInventory, makeModelCatalog, modelTargets } from '@onart/core';
import {
  makeFolderOpener,
  makeLoraHashFile,
  makeModelFiles,
  ownedFolder,
  POSTPROCESS_MODELS,
} from '@onart/infra';

import { leftoversOf } from './download-leftovers.ts';
import { ensureSpace } from './download-space.ts';
import { withHelperPicks } from './helper-picks.ts';
import { lostSource } from './lost-source.ts';
import {
  activeModelFiles,
  keyOf,
  makeFilesView,
  makeModelQueue,
  queuedOf,
  queuedRow,
} from './model-files-state.ts';
import { mainWeightsFolder } from './model-folder.ts';
import { makePresence } from './model-presence.ts';
import { helpersSettingsOf } from './settings-helpers.ts';
import { catalogRoots, firstWritable } from './model-roots.ts';

import type { StudioConfig } from './config.ts';
import type { DiskProbe, DownloaderOverrides, DownloadChain } from './download-space.ts';
import type { OrderedDownload, QueueEntry, QueueFile } from './model-download-queue.ts';
import type { ModelMeta, ModelQueue, Sources } from './model-files-state.ts';
import type { ChosenVariantsOf } from './submit-support.ts';
import type {
  Manifest,
  ModelCancelInput,
  ModelCancelResult,
  ModelDownloadInput,
  ModelDownloadResult,
  ModelFileRef,
  ModelFilesInput,
  ModelOpenFolderInput,
  ModelSource,
  ModelTargetFiles,
  Opened,
} from '@onart/contracts';
import type {
  AdapterRegistry,
  DownloadLeftovers,
  EventBus,
  FilePresence,
  FolderOpener,
  LlmCatalog,
  MemoryProbe,
  ModelCatalog,
  ModelFiles,
  ModelOriginStore,
  InventoryPart,
  ModelFileSpec,
  ModelRoot,
  ModelTarget,
  PostProcessModelSource,
} from '@onart/core';
import type { Logger } from 'pino';

/**
 * What a test replaces: the model roots (the real one is the studio's models folder), the
 * manifests and post-processing models that name what to download, and the downloader's
 * `fetch`, disk probe and retry knobs. By default the real folders and the real network.
 */
export interface ModelFileOverrides {
  roots?: readonly ModelRoot[];
  manifests?: readonly Manifest[];
  /** Models of the registry the file views leave out (the no-GPU stub in a world, which keeps the catalog's entries); `manifests` wins. */
  without?: readonly string[];
  postprocess?: readonly PostProcessModelSource[];
  downloader?: DownloaderOverrides;
  /** Opens a model's folder; Explorer unless a test brings its own (a test must never use that). */
  opener?: FolderOpener;
}

/** The `models.files | download | cancelDownload` use cases and the shutdown hook. */
export interface ModelFilesRoutes {
  /**
   * The files of the targets with their state and the progress of those being downloaded. With no input (or no `models`) the
   * «Встановлені» view: hand models and post-processing always, a catalog (template) model once a file of it is here or queued;
   * `{ models }` answers those models whatever their state (a catalog card). Each variant of a model carries its memory `fit`.
   * @throws AppError `NOT_FOUND` for a named model nobody registered
   */
  files(input?: ModelFilesInput): Promise<ModelTargetFiles[]>;
  /**
   * Which files of a model are on this PC or queued: by file name and size over the model roots, never by hash (x10). Every variant
   * of every role, in the manifest's order.
   */
  presence(manifest: Manifest): Promise<FilePresence[]>;
  /**
   * Queues the files that are not present for download into the first writable model root and
   * answers at once; the events carry the rest. `{ targets }` takes the chosen variant of each role (`models.variants`,
   * else the default); `{ files }` takes any variant by name, and an absent `variant` means the chosen one.
   * @throws AppError `NOT_FOUND` (unknown target, file or variant), `CONFLICT` (`no-model-root`,
   * `low-disk`, `stopping`, `shadowed`, `helper-file`)
   */
  download(input: ModelDownloadInput): Promise<ModelDownloadResult>;
  /** The model roots now in force, in the engine's search order; the writable ones are ours. */
  roots(): readonly ModelRoot[];
  /**
   * The «Дифузія» part of the deletion inventory: every file of every model and post-processing model that is on
   * disk, with who may delete it and which installed model needs it; `queued` are the files on the chain, which make their model a user of
   * what it shares and a folder a prune leaves. Hashes what it has not hashed before.
   */
  inventory(queued?: readonly ModelFileRef[]): Promise<InventoryPart>;
  /** Forgets the hashes of files deleted for good (paths lower case with `/`), in memory and in the saved cache. */
  forgetHashes(gone: ReadonlySet<string>): Promise<void>;
  /** The sha256 of a file under a model folder (`folder` relative to a root, `name` the file), hashed once and remembered; `undefined` when no root holds it. */
  hashOf(folder: string, name: string): Promise<string | undefined>;
  /**
   * Opens the folder of the model's main weights file in Explorer (`models.openFolder`), or with `drop` the folder a model file
   * of his own is dropped into, in the first writable root (made when absent).
   * @throws AppError `NOT_FOUND` for an unknown model or one whose own weights are not here; `CONFLICT` `no-model-root` for `drop` with no writable root
   */
  openFolder(input: ModelOpenFolderInput): Promise<Opened>;
  /** Aborts every queued and running download and answers once they ended. */
  cancelDownload(input?: ModelCancelInput): Promise<ModelCancelResult>;
  /** The model files queued or downloading now, with their place on the chain (`models.downloads` merges it with the hubs'). */
  downloads(): OrderedDownload[];
  /**
   * The `.part` leftovers of unfinished downloads in the download root (the first writable one), of the model files and of the
   * LoRA and GGUF files below `loras/hf` and `llm/hf`; it lists and deletes, and sweeps nothing.
   */
  leftovers: DownloadLeftovers;
  /** The name `models.list` gives a model, `undefined` for a post-processing model or one nobody registered. */
  modelName: (target: string) => string | undefined;
  /** The record of the files this queue downloaded; the purge of a deleted file ends its row. */
  origins: ModelOriginStore;
  /** Studio shutdown: aborts the downloads, waits for them to end and publishes nothing more. */
  stop(): Promise<void>;
}

/** What the model-file use cases are built from. */
export interface ModelFilesContext {
  /** The config now in force, read at each use: `paths.models` set by `settings.set` is the next download's root. */
  config: () => StudioConfig;
  dataDir: string;
  adapters: AdapterRegistry;
  bus: EventBus;
  log: Logger;
  /** The studio's one download chain (built in `model-services.ts`, shared with the LoRA downloads). */
  chain: DownloadChain;
  /** The files a model loads, role → variant (the studio's ONE `chosenVariants`: the user's choices over the fit pick). */
  chosenVariants: ChosenVariantsOf;
  /**
   * The GPU's total in MiB after a fresh reading: the last good one when the reading fails, `null` before the first good one.
   * What the variants' `fit` and the fit pick of the chosen files are judged against (x16).
   */
  gpuTotalMb: () => Promise<number | null>;
  /** The NVIDIA compute capability of the card now (null while unread): a file it cannot run is listed `unsupported`. */
  computeCap: () => number | null;
  /** The PC's RAM, the spill room of the `fit`. */
  memory: MemoryProbe;
  /** The assistant's catalog of the files on disk: the leftovers list the finished parts of a split GGUF download that failed (without it, only `.part` files). */
  llmCatalog?: Pick<LlmCatalog, 'files'> | undefined;
  /** Where a finished download writes its row, the uninstaller's proof that the studio fetched the file. */
  origins: ModelOriginStore;
  overrides?: ModelFileOverrides | undefined;
}

/** One file a `models.download` input names, with the target it belongs to (`spec.variant` is the file's variant). */
interface Wanted {
  readonly target: ModelTarget;
  readonly spec: ModelFileSpec;
}

const notFound = (message: string, details: Record<string, unknown>): AppError =>
  new AppError('NOT_FOUND', message, { details });

/** Whether a spec is the file a job would load: the chosen variant of its role, or a file with no variants. */
const isChosen = (spec: ModelFileSpec): boolean => spec.variant?.chosen !== false;

/** The spec a ref names: its variant when it gives one, else the chosen one of the role. */
const specOf = (target: ModelTarget, ref: ModelFileRef): ModelFileSpec | undefined =>
  target.files.find(
    (file) =>
      file.role === ref.role &&
      (ref.variant === undefined ? isChosen(file) : file.variant?.id === ref.variant),
  );

/** Picks the files a `models.download` input names, in the input's order, without repeats. */
const select = (targets: readonly ModelTarget[], input: ModelDownloadInput): Wanted[] => {
  const byId = new Map(targets.map((target) => [target.id, target]));
  const find = (id: string): ModelTarget =>
    byId.get(id) ??
    ((): never => {
      throw notFound(`No model or post-processing model "${id}" has files to download`, {
        target: id,
      });
    })();
  const refs =
    'targets' in input
      ? input.targets.flatMap((id) =>
          find(id)
            .files.filter(isChosen)
            .map((spec) => ({
              target: id,
              role: spec.role,
              ...(spec.variant && { variant: spec.variant.id }),
            })),
        )
      : input.files;
  const picked = new Map<string, Wanted>();
  for (const ref of refs) {
    const target = find(ref.target);
    const spec = specOf(target, ref);
    if (spec === undefined) {
      throw notFound(
        `"${ref.target}" has no downloadable file "${ref.role}"${ref.variant === undefined ? '' : ` of variant "${ref.variant}"`}`,
        { ...ref },
      );
    }
    picked.set(`${ref.target}\u0000${ref.role}\u0000${spec.variant?.id ?? ''}`, { target, spec });
  }
  return [...picked.values()];
};

/** The wanted files grouped per target, so the catalog judges (and hashes) only what was asked for. */
const grouped = (wanted: readonly Wanted[]): ModelTarget[] => {
  const byId = new Map<string, ModelTarget>();
  for (const { target, spec } of wanted) {
    const group = byId.get(target.id);
    byId.set(target.id, {
      id: target.id,
      kind: target.kind,
      files: [...(group?.files ?? []), spec],
    });
  }
  return [...byId.values()];
};

const sourcesOf = (
  {
    config,
    adapters,
    chosenVariants,
  }: Pick<ModelFilesContext, 'config' | 'adapters' | 'chosenVariants'>,
  overrides: ModelFileOverrides,
): Sources => {
  const manifests = (): readonly Manifest[] =>
    overrides.manifests ??
    adapters
      .list()
      .map((adapter) => adapter.manifest)
      .filter((manifest) => !(overrides.without ?? []).includes(manifest.id));
  return {
    roots: () => overrides.roots ?? catalogRoots(config()),
    manifests,
    postprocess: () =>
      withHelperPicks(
        overrides.postprocess ?? POSTPROCESS_MODELS,
        helpersSettingsOf(config()),
        overrides.roots ?? catalogRoots(config()),
      ),
    chosen: () =>
      Object.fromEntries(manifests().map((manifest) => [manifest.id, chosenVariants(manifest.id)])),
  };
};

const modelSource = (
  sources: Sources,
  id: string,
  role: string,
  variant: string | undefined,
): ModelSource | undefined => {
  const entry = sources.manifests().find((manifest) => manifest.id === id)?.sources?.[role];
  const found = entry?.variants.find((one) => one.id === variant);
  // a file of his own has no source: it is never downloaded
  return entry === undefined || found === undefined || !isUrlVariant(found)
    ? undefined
    : variantSource(entry, found);
};

const postprocessSource = (sources: Sources, kind: string): ModelSource | undefined =>
  sources.postprocess().find((model) => model.kind === kind)?.source;

/** The pinned source behind a target's file: its variant's for a model (the catalog's specs do not carry the URL). */
const sourceOf = (sources: Sources, target: ModelTarget, spec: ModelFileSpec): ModelSource =>
  (target.kind === 'model'
    ? modelSource(sources, target.id, spec.role, spec.variant?.id)
    : postprocessSource(sources, target.id)) ?? lostSource(target, spec);

/** A wanted file as the queue names it: target, role and, for a model, the variant. */
const refOf = ({ target, spec }: Wanted) => ({
  target: target.id,
  role: spec.role,
  ...(spec.variant && { variant: spec.variant.id }),
});

/** What `models.download` is built from. */
interface DownloadDeps {
  sources: Sources;
  catalog: ModelCatalog;
  disk: DiskProbe;
  queue: ModelQueue;
}

type FileStatus = Awaited<ReturnType<ModelCatalog['check']>>[number]['files'][number]['status'];

/** Refuses a file whose damaged copy sits in a read-only root: the engine reads that one first. */
const shadowGuard = ({ target, spec }: Wanted, status: FileStatus): void => {
  if (status.state === 'damaged' && status.readOnly) {
    throw conflictRefusal(
      'shadowed',
      `"${spec.name}" is damaged in ${status.root}, which the engine reads first: move that copy away, then download again`,
      { target: target.id, role: spec.role, path: status.path },
    );
  }
};

/**
 * The wanted files whose copy is not whole in any root. A damaged copy in a read-only root is
 * refused: the engine searches a read-only root first and would keep loading it, so a good copy
 * downloaded elsewhere would change nothing.
 */
const missingOf = async (catalog: ModelCatalog, wanted: readonly Wanted[]): Promise<Wanted[]> => {
  const judged = await catalog.check(grouped(wanted));
  const statusOf = ({ target, spec }: Wanted): FileStatus | undefined =>
    judged
      .find((one) => one.id === target.id)
      ?.files.find((one) => one.role === spec.role && one.variant?.id === spec.variant?.id)?.status;
  const missing = wanted.filter((one) => statusOf(one)?.state !== 'present');
  for (const one of missing) {
    const status = statusOf(one);
    if (status !== undefined) {
      shadowGuard(one, status);
    }
  }
  return missing;
};

/** The first writable root, the space check for the files, and the queue entries for them. */
const prepare = async (
  deps: DownloadDeps,
  fresh: readonly Wanted[],
): Promise<QueueFile<ModelMeta>[]> => {
  if (fresh.length === 0) {
    return [];
  }
  const root = firstWritable(deps.sources.roots())?.path;
  if (root === undefined) {
    throw conflictRefusal(
      'no-model-root',
      'No writable model folder is set: choose the models folder in the settings (paths.models), then download again',
    );
  }
  await ensureSpace(
    deps.disk,
    root,
    fresh.map(({ spec }) => spec),
  );
  return fresh.map(({ target, spec }) => {
    const source = sourceOf(deps.sources, target, spec);
    const meta = { ...refOf({ target, spec }), name: spec.name, folder: source.folder };
    return { key: keyOf(target.id, spec.role, spec.variant?.id), meta, source, root };
  });
};

/**
 * Stops what `models.cancelDownload` names and answers the entries that were pending: every download with no input, a target's with
 * `{ target }`, one file with `{ file }` (its variant absent: the role's chosen one, as a download reads it).
 */
const cancelled = async (
  queue: ModelQueue,
  sources: Sources,
  input: ModelCancelInput | undefined,
): Promise<QueueEntry<ModelMeta>[]> => {
  if (input !== undefined && 'file' in input) {
    const { target, role, variant } = input.file;
    const named = modelTargets(sources.manifests(), sources.postprocess(), sources.chosen()).find(
      (one) => one.id === target,
    );
    const which = variant ?? (named && specOf(named, input.file))?.variant?.id;
    return queue.cancelMatching(
      (meta) => meta.target === target && meta.role === role && meta.variant === which,
    );
  }
  const target = input?.target;
  return target === undefined
    ? queue.cancel()
    : queue.cancelMatching((meta) => meta.target === target);
};

const makeDownload =
  (deps: DownloadDeps) =>
  async (input: ModelDownloadInput): Promise<ModelDownloadResult> => {
    const { sources, catalog, queue } = deps;
    const guard = (): void => {
      if (queue.stopped) {
        throw conflictRefusal('stopping', 'The studio is stopping');
      }
    };
    guard();
    const wanted = select(
      modelTargets(sources.manifests(), sources.postprocess(), sources.chosen()),
      input,
    );
    // a file of his own has no download: only the family's URL roles are fetched
    const missing = (await missingOf(catalog, wanted)).filter(
      ({ spec }) => spec.variant?.origin !== 'local',
    );
    // a file another model's entry brings (a shared encoder or VAE) is not fetched twice: the second would find it there and fail
    const fresh = missing.filter((one) => queuedOf(queue, [one]).length === 0);
    const files = await prepare(deps, fresh);
    // From here on nothing awaits until the files are queued, so two calls never queue a file twice.
    guard();
    // one batch per file: a stop of one file aborts that file and no other
    for (const file of files) {
      queue.enqueue([file]);
    }
    return { queued: queuedOf(queue, missing) };
  };

/** Makes the folder the user drops a file into (ours to make) below the models folder, which carries the marker when made now. */
const makeDropFolder = async (root: string, drop: string): Promise<string> => {
  const folder = join(root, drop);
  await ownedFolder(root);
  await mkdir(folder, { recursive: true });
  return folder;
};

/**
 * The model-file procedures: core's catalog over the model root
 * (the studio's own models folder) lists the files, every role × variant of a model
 * with the chosen ones flagged (`models.variants` over the fit pick); core's one-at-a-time queue
 * over infra's downloader fills the first writable root. Progress and ends go to the event
 * stream as `models.download`; a file that is queued or downloading shows in `models.files`.
 * Downloads end when the studio stops (`stop`), inside the launcher's grace.
 */
export const buildModelFiles = (context: ModelFilesContext): ModelFilesRoutes => {
  const { dataDir, bus, log, chain, overrides = {} } = context;
  const modelLog = log.child({ module: 'models' });
  const sources = sourcesOf(context, overrides);
  const modelFiles: ModelFiles = makeModelFiles();
  const catalog = makeModelCatalog({
    files: modelFiles,
    hashes: makeLoraHashFile(join(dataDir, 'cache', 'models.json')),
    roots: sources.roots,
    onHashError: (path, error) => {
      modelLog.warn({ err: error, path }, 'cannot hash a model file');
    },
  });
  const queue = makeModelQueue({ chain, bus, log: modelLog, origins: context.origins });
  const presence = makePresence({
    files: modelFiles,
    roots: sources.roots,
    queued: (model, role, variant) => queue.get(keyOf(model, role, variant)) !== undefined,
  });
  const memory = async () => ({
    gpuTotalMb: await context.gpuTotalMb(),
    ramTotalMb: context.memory.read()?.totalMb ?? null,
  });
  const files = makeFilesView({
    sources,
    catalog,
    queue,
    presence,
    memory,
    own: (model) => context.chosenVariants(model, true),
    computeCap: context.computeCap,
  });
  const opener = overrides.opener ?? makeFolderOpener();
  const targets = (): ModelTarget[] =>
    modelTargets(sources.manifests(), sources.postprocess(), sources.chosen());
  const modelName = (target: string): string | undefined =>
    sources.manifests().find((manifest) => manifest.id === target)?.label;
  return {
    files,
    presence,
    roots: sources.roots,
    inventory: async (queued) =>
      diffusionInventory(sources.manifests(), await catalog.check(targets()), queued),
    modelName,
    origins: context.origins,
    leftovers: leftoversOf(
      context.llmCatalog,
      () => firstWritable(sources.roots())?.path,
      targets,
      modelName,
    ),
    forgetHashes: (gone) => catalog.forget(gone),
    hashOf: (folder, name) => catalog.hashOf(folder, name),
    openFolder: async (input) => {
      if ('drop' in input) {
        const root = firstWritable(sources.roots())?.path;
        if (root === undefined) {
          throw conflictRefusal(
            'no-model-root',
            'No writable model folder is set: choose the models folder in the settings (paths.models)',
          );
        }
        await opener.open(await makeDropFolder(root, input.drop));
        return { opened: true };
      }
      const { id } = input;
      const target = (await files({ models: [id] })).find((one) => one.id === id);
      await opener.open(mainWeightsFolder(target ?? { id, files: [] }));
      return { opened: true };
    },
    download: makeDownload({ sources, catalog, disk: chain.disk, queue }),
    cancelDownload: async (input) => {
      const stopped = await cancelled(queue, sources, input);
      return { cancelled: stopped.flatMap((entry) => queuedRow(entry)) };
    },
    downloads: () => activeModelFiles(queue, sources.manifests()),
    stop: () => queue.stop(),
  };
};
