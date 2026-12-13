import { join } from 'node:path';

import { GENERIC_CHECKPOINT } from '@onart/comfy-template';
import { claimedFilesOf, makeLocalModels } from '@onart/core';
import {
  HELPER_SEED,
  makeHubInstallStore,
  makeLocalModelFiles,
  makeLocalModelStore,
} from '@onart/infra';

import { makeInstalledCheckpoints } from './installed-checkpoints.ts';
import { adapterOf } from './template-catalog.ts';

import { isGeneratedFrame } from '@onart/contracts';

import type {
  DiffusionLocal,
  FileSignature,
  HubInstall,
  ModelAdapter,
  TemplateEntry,
} from '@onart/contracts';
import type {
  EventBus,
  FamilyContext,
  HubInstallStore,
  InstalledCheckpoint,
  LocalModel,
  LocalModelFiles,
  LocalModelStore,
  LocalModels,
  ModelRoot,
  UnbuiltRow,
  UnbuiltTemplate,
} from '@onart/core';
import type { TemplateCatalog } from './template-catalog.ts';
import type { Logger } from 'pino';

/** What the studio's model files of the user's own are built from. */
export interface LocalModelsInputs {
  readonly dataDir: string;
  /** The catalog of templates: the entries a file's family is looked for among. */
  readonly templates: Pick<TemplateCatalog, 'entries' | 'unbuilt'>;
  /** The bus: a finished frame of a model of his own that had none ends its «не перевірено». */
  readonly bus: Pick<EventBus, 'publish' | 'subscribe'>;
  /** Which of these model ids the frames were ever made with (`FrameRepository.modelsDrawn`); without it nothing reads as unverified. */
  readonly drawn?: (ids: readonly string[]) => ReadonlySet<string>;
  readonly log: Pick<Logger, 'warn'>;
  /** Whether the engine in use has the GGUF node pack (`makeGgufFlag`), read at each judgement; without it a GGUF file waits for the engine. */
  readonly gguf?: () => boolean;
  /** Once aborted nothing new is started. */
  readonly signal?: AbortSignal;
  /** Epoch ms the scan reads to tell it is due; `Date.now` unless a test moves time by hand. */
  readonly now?: () => number;
  /** What a test replaces: the file system, the cache file and the records of the installed Hugging Face checkpoints. */
  readonly overrides?: {
    readonly files?: LocalModelFiles;
    readonly store?: LocalModelStore;
    readonly installs?: HubInstallStore;
  };
}

/** The model files of his own, as the studio wires them: the core service, and what the registry and the catalog read of it. */
export interface WiredLocalModels extends LocalModels {
  /** Says where the model roots are; until then nothing is scanned. */
  bindRoots(roots: () => readonly ModelRoot[]): void;
  /** Says where `models.families` is read; until then no family is chosen. */
  bindFamilies(read: () => Readonly<Record<string, string>>): void;
  /** The model each runnable file makes, as an adapter: the same array until a file, the entries or a family choice changes. */
  adapters(): readonly ModelAdapter[];
  /** The files that cannot run (or whose hash is being counted), as the catalog's reason rows. */
  rows(): readonly UnbuiltTemplate[];
  /** What the catalog row of a runnable model of his own says of its file. */
  localOf(id: string): DiffusionLocal | undefined;
  /** The record of the checkpoint installed from the Hugging Face repo `repo`, or `undefined`. */
  installed(repo: string): HubInstall | undefined;
  /** Whether a model is a checkpoint installed from Hugging Face (its record is held). */
  isInstalled(id: string): boolean;
  /** The records of every installed checkpoint. */
  installs(): readonly InstalledCheckpoint[];
  /**
   * Keeps the record of the model `id` (atomically: a failed write leaves the old one or none and throws), and makes the model from it at
   * once; the studio is told. The file is not here yet: «installed» is the file's presence.
   */
  install(id: string, record: HubInstall): Promise<void>;
  /** Ends the record of the model `id`, and with it the model; the studio is told. A record that is not held is no error. */
  uninstall(id: string): Promise<void>;
  /** `true` once a finished frame was made with the checkpoint `id` installed from Hugging Face, `false` before; `undefined` for any other model. */
  verifiedOf(id: string): boolean | undefined;
}

/** The names of the entries a row points at, by entry id; an id no entry has (`generic`) is left out. */
function labelsOf(
  model: LocalModel,
  entries: readonly TemplateEntry[],
): Record<string, string> | undefined {
  const named = [model.family, model.similar, ...model.candidates].flatMap((id) => {
    const label = entries.find((entry) => entry.manifest.id === id)?.manifest.label;
    return id === undefined || label === undefined ? [] : [[id, label] as const];
  });
  return named.length === 0 ? undefined : Object.fromEntries(named);
}

/** What a row says of a file of his own; `unverified` is the ids of the files that run and have made no frame here yet. */
const localOfModel = (
  model: LocalModel,
  entries: readonly TemplateEntry[],
  unverified: ReadonlySet<string>,
): DiffusionLocal => ({
  file: model.file,
  folder: model.folder,
  familyFrom: model.familyFrom,
  candidates: [...model.candidates],
  ...(model.refusal === undefined ? {} : { refusal: model.refusal }),
  ...(model.entry === undefined ? {} : { verified: !unverified.has(model.id) }),
  ...(model.family === undefined ? {} : { family: model.family }),
  ...(model.similar === undefined ? {} : { similar: model.similar }),
  ...(model.architecture === undefined ? {} : { architecture: model.architecture }),
  ...(labelsOf(model, entries) === undefined ? {} : { labels: labelsOf(model, entries) }),
});

/** The catalog's reason row of a file that cannot run (or whose hash is being counted). */
const unbuiltOf = (model: LocalModel, local: DiffusionLocal): UnbuiltTemplate => ({
  id: model.id,
  title: model.label,
  reason: model.reason ?? '',
  ...(model.cause === undefined ? {} : { cause: model.cause }),
  bytes: model.bytes,
  local,
});

/**
 * What the catalog shows of the models of his own: the rows of the files that cannot run, and what a runnable file says of itself. An
 * installed checkpoint is neither: its record stays when it cannot run, and it runs again once its family does.
 */
const viewsOf = (
  core: LocalModels,
  templates: Pick<TemplateCatalog, 'entries'>,
): Pick<WiredLocalModels, 'rows' | 'localOf'> => ({
  rows: () =>
    core
      .models()
      .flatMap((model) =>
        model.entry === undefined && model.repo === undefined
          ? [unbuiltOf(model, localOfModel(model, templates.entries(), core.unverified()))]
          : [],
      ),
  localOf: (id) => {
    const model = core.models().find((one) => one.id === id);
    return model === undefined || model.repo !== undefined
      ? undefined
      : localOfModel(model, templates.entries(), core.unverified());
  },
});

/** The signatures of the families whose template waits for the engine, one array per state of the catalog's unbuilt rows. */
function waitingOf(templates: Pick<TemplateCatalog, 'unbuilt'>): () => readonly FileSignature[] {
  let rows: readonly UnbuiltRow[] | undefined;
  let signatures: readonly FileSignature[] = [];
  return () => {
    const now = templates.unbuilt();
    if (now !== rows) {
      rows = now;
      signatures = now.flatMap((row) => (row.signature === undefined ? [] : [row.signature]));
    }
    return signatures;
  };
}

/**
 * The families a file is judged against, read at each call: the catalog's entries, the generic checkpoint graph and the signatures of the families
 * whose template waits for the engine (none without a catalog of templates), and whether the engine has the GGUF pack. Files of his own and Hugging Face repos are judged by the same.
 */
export const familyContextOf = (
  templates: Pick<TemplateCatalog, 'entries' | 'unbuilt'> | undefined,
  gguf?: () => boolean,
  minModelBytes?: number,
): (() => FamilyContext) => {
  const waiting = templates === undefined ? () => [] : waitingOf(templates);
  return () => ({
    entries: templates?.entries() ?? [],
    generic: GENERIC_CHECKPOINT,
    chosen: undefined,
    waiting: waiting(),
    ...(gguf === undefined ? {} : { gguf: gguf() }),
    ...(minModelBytes === undefined ? {} : { minModelBytes }),
  });
};

/**
 * The model files of the user's own: scanned off every request's path over the model roots, kept in
 * `data/cache/local-models.json`, matched to a family by their header. Read-only; no file is written into a root and nothing is loaded.
 */
export const buildLocalModels = ({
  dataDir,
  templates,
  bus,
  drawn,
  log,
  gguf,
  signal,
  now = Date.now,
  overrides,
}: LocalModelsInputs): WiredLocalModels => {
  let roots: (() => readonly ModelRoot[]) | undefined;
  let families: () => Readonly<Record<string, string>> = () => ({});
  const changed = (): void => {
    bus.publish({ type: 'models.catalog-changed', data: {} });
  };
  const held = makeInstalledCheckpoints({
    store:
      overrides?.installs ?? makeHubInstallStore({ dir: join(dataDir, 'catalog', 'installs') }),
    changed,
    log,
  });
  const core = makeLocalModels({
    files: overrides?.files ?? makeLocalModelFiles(),
    store: overrides?.store ?? makeLocalModelStore(join(dataDir, 'cache', 'local-models.json')),
    roots: () => roots?.(),
    installs: held.current,
    // the weights of the helper models that lie in a scanned folder (SeedVR2's) are no model of his
    claimed: () => claimedFilesOf(HELPER_SEED),
    entries: templates.entries,
    generic: GENERIC_CHECKPOINT,
    families: () => families(),
    waiting: waitingOf(templates),
    ...(gguf === undefined ? {} : { gguf }),
    ...(drawn === undefined ? {} : { drawn }),
    changed,
    onError: (error) => {
      log.warn({ err: error }, 'the model files of his own were not read');
    },
    now,
    ...(signal === undefined ? {} : { signal }),
  });
  bus.subscribe((event) => {
    if (event.type === 'frame.created' && isGeneratedFrame(event.data)) {
      core.noteFrame(event.data.model);
    }
  });
  let seen: readonly LocalModel[] | undefined;
  let served: readonly ModelAdapter[] = [];
  return {
    ...core,
    async load() {
      await core.load();
      await held.load();
    },
    installed: held.installed,
    isInstalled: held.has,
    installs: held.current,
    install: held.put,
    uninstall: held.remove,
    verifiedOf: (id) => (held.has(id) ? !core.unverified().has(id) : undefined),
    bindRoots: (read) => {
      roots = read;
    },
    bindFamilies: (read) => {
      families = read;
    },
    adapters: () => {
      const models = core.models();
      if (models !== seen) {
        seen = models;
        served = models.flatMap(({ entry }) => (entry === undefined ? [] : [adapterOf(entry)]));
      }
      return served;
    },
    ...viewsOf(core, templates),
  };
};
