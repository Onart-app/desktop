import { AppError, holdsOwnWeights, variantFileName } from '@onart/contracts';
import { makeGetModelFiles, runsOn } from '@onart/core';

import { activeFieldsOf, DownloadQueue } from './model-download-queue.ts';
import { anyHere, variantFit } from './model-presence.ts';

import type { OrderedDownload, QueueEntry } from './model-download-queue.ts';
import type { ModelFilesContext } from './model-files.ts';
import type {
  FitTier,
  Manifest,
  ModelFileQueued,
  ModelFilesInput,
  ModelTargetFiles,
} from '@onart/contracts';
import type {
  ChosenVariants,
  FilePresence,
  MemoryBudget,
  ModelCatalog,
  ModelRoot,
  PostProcessModelSource,
} from '@onart/core';

// The read side of the model files: what the studio reads at each call, what the download queue keeps per file,
// and the `models.files` answer. `model-files.ts` builds the procedures over these.

/** What `buildModelFiles` reads each time it is asked, so a changed setting or a hot-swapped adapter shows at once. */
export interface Sources {
  roots: () => readonly ModelRoot[];
  manifests: () => readonly Manifest[];
  postprocess: () => readonly PostProcessModelSource[];
  /** The user's `models.variants` now in force: which variant of each role counts. */
  chosen: () => ChosenVariants;
}

/** What the model queue keeps per file for its events and listings. */
export interface ModelMeta {
  readonly target: string;
  readonly role: string;
  /** The variant of the role; absent for post-processing. */
  readonly variant?: string | undefined;
  readonly name: string;
  /** The folder under the models root the file lands in (the source's own). */
  readonly folder: string;
}

/** The queue of model downloads. */
export type ModelQueue = DownloadQueue<ModelMeta>;

/** A file's identity in the queue: `target\0role\0variant` (an empty variant for post-processing). */
export const keyOf = (target: string, role: string, variant?: string): string =>
  `${target}\u0000${role}\u0000${variant ?? ''}`;

/** The `variant` key of an event or a listing row, there only when the file has a variant. */
const variantPart = (variant: string | undefined): { variant?: string } =>
  variant === undefined ? {} : { variant };

/** The `modelName` key of a listing row, there only when the model has a manifest. */
const labelPart = (label: string | undefined): { modelName?: string } =>
  label === undefined ? {} : { modelName: label };

/**
 * The queue entry that brings the file `name` of `folder`: the file's own, else another model's entry for the same place (two models
 * that name one file, a text encoder or a VAE, are brought by whichever asked first; a second fetch would find the file there and fail).
 */
const queuedAt = (
  queue: ModelQueue,
  own: string,
  place: { readonly folder: string; readonly name: string },
): QueueEntry<ModelMeta> | undefined => {
  const same = (meta: ModelMeta): boolean =>
    meta.folder.toLowerCase() === place.folder.toLowerCase() &&
    meta.name.toLowerCase() === place.name.toLowerCase();
  return queue.get(own) ?? queue.entries().find((entry) => same(entry.meta));
};

/** The queued or downloading files among `wanted` (a ref's `variant` is exact; a file another model's entry brings counts), in the order of `wanted`. */
export const queuedOf = (
  queue: ModelQueue,
  wanted: readonly {
    target: { id: string };
    spec: { role: string; variant?: { id: string } | undefined; folder: string; name: string };
  }[],
): ModelFileQueued[] =>
  wanted.flatMap(({ target, spec }) =>
    queuedAt(queue, keyOf(target.id, spec.role, spec.variant?.id), spec) === undefined
      ? []
      : [
          {
            target: target.id,
            role: spec.role,
            ...(spec.variant && { variant: spec.variant.id }),
            name: spec.name,
          },
        ],
  );

/** The queue entry as a `ModelFileQueued` row, or nothing for a file that is not in the queue. */
export const queuedRow = (entry: QueueEntry<ModelMeta> | undefined): ModelFileQueued[] =>
  entry === undefined
    ? []
    : [
        {
          target: entry.meta.target,
          role: entry.meta.role,
          ...variantPart(entry.meta.variant),
          name: entry.meta.name,
        },
      ];

/**
 * Every file of the queue as `models.downloads` lists it, with its place on the chain and, for a catalog model, the manifest's
 * `label` (the name `models.list` gives it, which a model with files still to come is not in yet).
 */
export const activeModelFiles = (
  queue: ModelQueue,
  manifests: readonly Pick<Manifest, 'id' | 'label'>[],
): OrderedDownload[] =>
  queue.entries().map((entry) => ({
    order: entry.order,
    download: {
      catalog: 'models',
      target: entry.meta.target,
      ...labelPart(manifests.find((one) => one.id === entry.meta.target)?.label),
      role: entry.meta.role,
      ...variantPart(entry.meta.variant),
      ...activeFieldsOf(entry),
      run: queue.runOf(entry),
    },
  }));

/** How far a file's download is, when it is queued or running. */
const progressOf = (
  queue: ModelQueue,
  { target, role, variant }: { target: string; role: string; variant?: string },
  place: { readonly folder: string; readonly name: string },
) => {
  const entry = queuedAt(queue, keyOf(target, role, variant), place);
  return entry === undefined
    ? undefined
    : {
        state: entry.state,
        received: entry.received,
        total: entry.total,
        percent: entry.percent,
        run: queue.runOf(entry),
      };
};

/** The model's own manifest by id among `manifests`, or a `NOT_FOUND`. */
const manifestNamed = (manifests: readonly Manifest[], id: string): Manifest =>
  manifests.find((manifest) => manifest.id === id) ??
  ((): never => {
    throw new AppError('NOT_FOUND', `No model "${id}" is registered`, { details: { model: id } });
  })();

/** The «Встановлені» models: a model with files once a file of it is here or queued, a model with none (the stub) always. */
const installedOf = async (
  manifests: readonly Manifest[],
  presence: (manifest: Manifest) => Promise<FilePresence[]>,
): Promise<Manifest[]> => {
  const shown = await Promise.all(
    manifests.map(
      async (manifest) => manifest.sources === undefined || anyHere(await presence(manifest)),
    ),
  );
  return manifests.filter((_, at) => shown[at]);
};

/** A file's place among the models: its folder under the root and its name, lower case. */
const placeKey = (folder: string, name: string): string => `${folder}/${name}`.toLowerCase();

/** Whether a model counts as a user of the files it names: an own-weights file of it is here, or one of its files is queued. */
const isInstalled = async (
  manifest: Manifest,
  presence: (manifest: Manifest) => Promise<FilePresence[]>,
): Promise<boolean> =>
  (await presence(manifest)).some(
    (one) => one.queued || (one.present && holdsOwnWeights(manifest.catalog?.roles, one.role)),
  );

/**
 * The installed models that name each of `wanted` (a folder and a file name), by the file's place: the models a delete of it would break
 * besides the row's own. Only a model that names a file is looked at on disk, so a file nobody shares costs no presence read.
 */
const usersOfFiles = async (
  all: readonly Manifest[],
  presence: (manifest: Manifest) => Promise<FilePresence[]>,
  wanted: readonly { folder: string; name: string }[],
): Promise<Map<string, Pick<Manifest, 'id' | 'label'>[]>> => {
  const naming = new Map<string, Manifest[]>();
  for (const manifest of all) {
    for (const entry of Object.values(manifest.sources ?? {})) {
      for (const variant of entry.variants) {
        const key = placeKey(entry.folder, variantFileName(variant));
        naming.set(key, [...new Set([...(naming.get(key) ?? []), manifest])]);
      }
    }
  }
  const installed = new Map<string, Promise<boolean>>();
  const users = new Map<string, Pick<Manifest, 'id' | 'label'>[]>();
  for (const { folder, name } of wanted) {
    const key = placeKey(folder, name);
    const sharers = naming.get(key) ?? [];
    if (users.has(key) || sharers.length < 2) {
      continue; // one model names it: nobody else to name
    }
    const here = await Promise.all(
      sharers.map((manifest) => {
        const known = installed.get(manifest.id) ?? isInstalled(manifest, presence);
        installed.set(manifest.id, known);
        return known;
      }),
    );
    users.set(
      key,
      sharers.filter((_, at) => here[at]).map(({ id, label }) => ({ id, label })),
    );
  }
  return users;
};

/** The queue of model downloads on the studio's one chain; its progress and ends go to the event stream as `models.download`. */
export const makeModelQueue = ({
  chain,
  bus,
  log,
  origins,
}: Pick<ModelFilesContext, 'chain' | 'bus' | 'log' | 'origins'>): ModelQueue => {
  const queue: ModelQueue = new DownloadQueue({
    run: chain.run,
    nextOrder: chain.next,
    log,
    what: 'model',
    // a landed file's row is written in the step that ends its download, so a file the studio fetched is never without it
    onDownloaded: ({ meta, total }, outcome) => {
      try {
        if (outcome.sha256 === undefined) {
          throw new AppError('INTERNAL', 'The downloader reported no sha256');
        }
        origins.put({
          sha256: outcome.sha256,
          path: [meta.folder, outcome.file].filter((part) => part !== '').join('/'),
          bytes: total,
        });
      } catch (error) {
        log.error({ err: error, name: meta.name }, 'cannot store the origin of a downloaded model');
      }
    },
    // the files of one model are one download: its figure (`run`) is the studio's, whichever file the event is about
    ownerOf: (meta) => meta.target,
    publish: (entry, state, error) => {
      const { target, role, variant, name } = entry.meta;
      const { received, total, percent } = entry;
      const data = {
        target,
        role,
        ...variantPart(variant),
        name,
        state,
        received,
        total,
        percent,
        run: queue.runOf(entry),
      };
      bus.publish({
        type: 'models.download',
        data: error === undefined ? data : { ...data, error },
      });
    },
  });
  return queue;
};

/** What `models.files` is answered from. */
interface FilesDeps {
  sources: Sources;
  catalog: ModelCatalog;
  queue: ModelQueue;
  presence: (manifest: Manifest) => Promise<FilePresence[]>;
  /** The GPU total (after a fresh reading) and the PC's RAM the variants' `fit` is judged against. */
  memory: () => Promise<MemoryBudget>;
  /** The variant of each role the studio itself would load for a model, whatever the user stored (`chosenVariants` with no stored pick). */
  own: (model: string) => Readonly<Record<string, string>>;
  /** The NVIDIA compute capability of the card, null while unread: a file above it is flagged `unsupported`. */
  computeCap: () => number | null;
}

/** What the studio judges of a variant besides the manifest's facts. */
interface Judgement {
  readonly fit: FitTier | undefined;
  /** The variant of the role the studio would load on its own, whatever the user stored. */
  readonly studioPick: string | undefined;
  /** The card cannot run the file. */
  readonly unsupported: boolean;
  /** The file is a stranger's: the checkpoint of a Hugging Face repo the studio installed, which no review stands behind. */
  readonly stranger: boolean;
}

/** Whether a variant is the file of a stranger's repo (a checkpoint installed from Hugging Face), which is never crowned. */
const isStrangers = (manifest: Manifest | undefined, role: string, variant: string): boolean =>
  manifest?.catalog?.source === 'hub' &&
  manifest.sources?.[role]?.variants.find((one) => one.id === variant)?.origin === 'community';

/** Whether the card is below the floor of a variant's file (the 4-bit float formats need Blackwell); an unread card is never. */
const belowFloor = (
  manifest: Manifest | undefined,
  role: string,
  variant: string,
  card: number | null,
): boolean => {
  const file = manifest?.sources?.[role]?.variants.find((one) => one.id === variant);
  return file !== undefined && !runsOn(file, card);
};

/**
 * A variant of the listing with its `fit`, the crown (the studio's own pick, else the manifest's default; never a stranger's file) and
 * the mark of a file the card cannot run.
 */
const judgedVariant = <V extends { readonly id: string; readonly default: boolean }>(
  variant: V,
  { fit, studioPick, unsupported, stranger }: Judgement,
) => ({
  ...variant,
  ...(fit && { fit }),
  recommended:
    !stranger && (studioPick === undefined ? variant.default : studioPick === variant.id),
  ...(unsupported && { unsupported }),
});

/**
 * `models.files` (x10): the «Встановлені» view with no input (post-processing always, a model once a file of it is here or
 * queued), or exactly the named models. Every variant of a model carries the `fit` of the set it would make.
 */
export const makeFilesView =
  ({ sources, catalog, queue, presence, memory: memoryNow, own, computeCap }: FilesDeps) =>
  async (input: ModelFilesInput | undefined): Promise<ModelTargetFiles[]> => {
    // the GPU is read first: a model the user chose no file for loads the one that fits it
    const memory = await memoryNow();
    const all = sources.manifests();
    const named = input?.models;
    const manifests =
      named === undefined
        ? await installedOf(all, presence)
        : named.map((id) => manifestNamed(all, id));
    const judged = await makeGetModelFiles({
      catalog,
      manifests: () => manifests,
      postprocess: () => (named === undefined ? sources.postprocess() : []),
      chosen: sources.chosen,
    })();
    const chosen = sources.chosen();
    const card = computeCap();
    const users = await usersOfFiles(
      all,
      presence,
      judged.flatMap((target) => target.files.map(({ folder, name }) => ({ folder, name }))),
    );
    return judged.map((target) => {
      const manifest = manifests.find((one) => one.id === target.id);
      return {
        id: target.id,
        kind: target.kind,
        complete: target.complete,
        ...(manifest?.catalog?.roles !== undefined && { roles: manifest.catalog.roles }),
        files: target.files.map(({ role, variant, name, folder, bytes, status }) => {
          const download = progressOf(
            queue,
            { target: target.id, role, ...(variant && { variant: variant.id }) },
            { folder, name },
          );
          const fit =
            manifest === undefined || variant === undefined
              ? undefined
              : variantFit(
                  manifest,
                  chosen[target.id] ?? {},
                  { role, variant: variant.id },
                  memory,
                );
          const usedBy = (users.get(placeKey(folder, name)) ?? [])
            .filter((model) => model.id !== target.id)
            .map((model) => model.label);
          return {
            role,
            ...(variant && {
              variant: judgedVariant(variant, {
                fit,
                studioPick: own(target.id)[role],
                unsupported: belowFloor(manifest, role, variant.id, card),
                stranger: isStrangers(manifest, role, variant.id),
              }),
            }),
            name,
            folder,
            bytes,
            status,
            ...(download && { download }),
            ...(usedBy.length > 0 && { usedBy }),
          };
        }),
      };
    });
  };
