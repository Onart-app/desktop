import { fitTier, variantFileName } from '@onart/contracts';
import { diffusionNeedMb, isCatalogManifest } from '@onart/core';

import type { FitTier, Manifest } from '@onart/contracts';
import type {
  EventBus,
  FilePresence,
  FoundModelFile,
  MemoryBudget,
  ModelFiles,
  ModelRoot,
} from '@onart/core';

// What the «Дифузія» catalog and the «Встановлені» view need to know about a model's files without hashing them:
// is each file here (name and size, as the submit guard looks), and how the model would fit this PC with a file swapped in.

/** A model file as the manifest names it: the folder under a root, the file name and the size it must have. */
interface WantedFile {
  folder: string;
  name: string;
  bytes: number;
}

/**
 * The ONE rule of «is the file here» (this finds it, {@link holdsWhole} says yes or no): the first root that holds a file of that name decides, as the engine loads the
 * first copy it finds; right size is whole, any other size is a damaged copy that does not count (hashing is the catalog's job,
 * not this look's). `makePresence`, the submit guard (`makeMissingFiles`) and the cache of the variant pick all ask here.
 */
export const locateWhole = async (
  locate: ModelFiles['locate'],
  roots: readonly ModelRoot[],
  file: WantedFile,
): Promise<FoundModelFile | undefined> => {
  for (const root of roots) {
    const found = await locate(root.path, file.folder, file.name);
    if (found !== undefined) {
      return found.sizeBytes === file.bytes ? found : undefined;
    }
  }
  return undefined;
};

/** Whether the file is here whole: {@link locateWhole} found it. */
export const holdsWhole = async (
  locate: ModelFiles['locate'],
  roots: readonly ModelRoot[],
  file: WantedFile,
): Promise<boolean> => (await locateWhole(locate, roots, file)) !== undefined;

/** What {@link makePresence} looks through. */
export interface PresenceDeps {
  /** The read-only locator over a model root: one `stat`, no hashing. */
  files: Pick<ModelFiles, 'locate'>;
  /** The model roots in the engine's search order, read at each call (`paths.models` is live). */
  roots: () => readonly ModelRoot[];
  /** Whether the file waits in the download queue or is being downloaded. */
  queued: (model: string, role: string, variant: string) => boolean;
}

/**
 * The presence of every variant of every role of a manifest, in the manifest's order (the rule is {@link holdsWhole}'s).
 */
export const makePresence =
  ({ files, roots, queued }: PresenceDeps) =>
  async (manifest: Manifest): Promise<FilePresence[]> => {
    const out: FilePresence[] = [];
    for (const [role, entry] of Object.entries(manifest.sources ?? {})) {
      for (const variant of entry.variants) {
        out.push({
          role,
          variant: variant.id,
          present: await holdsWhole(files.locate, roots(), {
            folder: entry.folder,
            name: variantFileName(variant),
            bytes: variant.bytes,
          }),
          queued: queued(manifest.id, role, variant.id),
        });
      }
    }
    return out;
  };

/** What {@link makeWholeVariants} reads. */
export interface WholeVariantsDeps {
  /** The presence of a manifest's files (`makePresence`): the one rule, asked off the request path. */
  presence: (manifest: Manifest) => Promise<readonly FilePresence[]>;
  /** The manifests whose files are asked about, read at each refresh. */
  manifests: () => readonly Manifest[];
  /** Told the ids of the models whose answer changed, after the cache took the new one (the views read it again). */
  changed?: (models: readonly string[]) => void;
  /** Told why a refresh failed; the cache keeps the answer it had. */
  onError?: (error: unknown) => void;
  /** Once aborted (the studio is stopping) the cache starts no read and a read under way tells and logs nothing. */
  signal?: AbortSignal;
}

/** The answer of the variant pick about the files on disk, read with no file system call. */
export interface WholeVariants {
  /** Whether the variant's file was whole at the last refresh; `false` until the first one has finished. */
  readonly whole: (model: string, role: string, variant: string) => boolean;
  /**
   * Reads every manifest's files again and swaps the answer in at once, so a read never sees a half-filled one. A call made
   * while a read is running joins it and makes it run once more after, so the files that changed meanwhile are seen.
   */
  readonly refresh: () => Promise<void>;
}

/**
 * The presence of every variant of every role of a manifest as the cache `whole` last read it (`makeWholeVariants`), with no file system
 * call: what a view that runs on every request asks in place of {@link makePresence} (the helper catalog's «Для: …» of a decoder). A file on
 * its way to the disk is not told (`queued` is false), and the cache says nothing before its first read.
 */
export const cachedPresence =
  (whole: WholeVariants['whole']) =>
  (manifest: Manifest): FilePresence[] =>
    Object.entries(manifest.sources ?? {}).flatMap(([role, entry]) =>
      entry.variants.map((variant) => ({
        role,
        variant: variant.id,
        present: whole(manifest.id, role, variant.id),
        queued: false,
      })),
    );

/** The ids of the models whose set of whole files differs between two answers. */
const changedModels = (
  before: ReadonlyMap<string, ReadonlySet<string>>,
  after: ReadonlyMap<string, ReadonlySet<string>>,
): string[] =>
  [...new Set([...before.keys(), ...after.keys()])].filter((model) => {
    const was = before.get(model) ?? new Set<string>();
    const now = after.get(model) ?? new Set<string>();
    return was.size !== now.size || [...now].some((key) => !was.has(key));
  });

/**
 * The cache the variant pick (`fitDefaultVariants`, which keeps the variant that is installed when the fitted one is not) reads in
 * place of the disk: the pick runs on a request's path (`models.files`, the hub rows, a submit, a memory refresh), where a stat per
 * root and variant would stop the studio on a sleeping drive. The answer is `holdsWhole`'s, through `makePresence`, taken off that
 * path (`refresh`: at start, after a download, a delete and a change of the model roots, `keepWholeVariantsFresh`).
 */
export const makeWholeVariants = ({
  presence,
  manifests,
  changed,
  onError,
  signal,
}: WholeVariantsDeps): WholeVariants => {
  const stopped = (): boolean => signal?.aborted === true;
  let answer: ReadonlyMap<string, ReadonlySet<string>> = new Map();
  let running: Promise<void> | undefined;
  let again = false;
  const read = async (): Promise<void> => {
    const next = new Map<string, ReadonlySet<string>>();
    await Promise.all(
      manifests().map(async (manifest) => {
        const here = (await presence(manifest)).filter((file) => file.present);
        if (here.length > 0) {
          next.set(manifest.id, new Set(here.map((file) => `${file.role}/${file.variant}`)));
        }
      }),
    );
    if (stopped()) {
      return;
    }
    const moved = changedModels(answer, next);
    answer = next;
    if (moved.length > 0) {
      changed?.(moved);
    }
  };
  /** Whether a refresh was asked for while a read ran; asking resets it, as the run that takes it reads once more. */
  const takeAgain = (): boolean => {
    const asked = again;
    again = false;
    return asked;
  };
  const run = async (): Promise<void> => {
    do {
      try {
        await read();
      } catch (error) {
        if (!stopped()) {
          onError?.(error);
        }
      }
    } while (takeAgain() && !stopped());
    // in the same turn as the last look at `again`: a refresh asked now starts a run of its own
    running = undefined;
  };
  return {
    whole: (model, role, variant) => answer.get(model)?.has(`${role}/${variant}`) === true,
    refresh: () => {
      if (stopped()) {
        return Promise.resolve();
      }
      if (running === undefined) {
        running = run();
      } else {
        again = true;
      }
      return running;
    },
  };
};

/**
 * Keeps a {@link WholeVariants} fresh from the events that move the files and the folders they lie in: a download that ended, a
 * delete or a restore (`models.files`), and a change of the model roots (`rootsKey` names them as plain config values, no file
 * system call, so a `settings.changed` for any other setting reads nothing). Returns the unsubscribe.
 */
export const keepWholeVariantsFresh = ({
  bus,
  cache,
  rootsKey,
}: {
  bus: Pick<EventBus, 'subscribe'>;
  cache: Pick<WholeVariants, 'refresh'>;
  rootsKey: () => string;
}): (() => void) => {
  let roots = rootsKey();
  return bus.subscribe((event) => {
    if (
      event.type === 'models.files' ||
      (event.type === 'models.download' && event.data.state === 'downloaded')
    ) {
      void cache.refresh();
    } else if (event.type === 'settings.changed' && rootsKey() !== roots) {
      roots = rootsKey();
      void cache.refresh();
    }
  });
};

/** Whether any file of the model is here or queued: a catalog model with none stays out of «Встановлені». */
export const anyHere = (presence: readonly FilePresence[]): boolean =>
  presence.some((file) => file.present || file.queued);

/**
 * How the model would fit this PC with `variant` swapped into the role of its `chosen` files (the variant menu's mark):
 * the one judgement of the catalog, `fitTier` over `diffusionNeedMb`. `undefined` for a manifest that is no catalog row (its roles
 * have no kind to judge); `unknown` without a GPU reading.
 */
export const variantFit = (
  manifest: Manifest,
  chosen: Readonly<Record<string, string>>,
  swap: { role: string; variant: string },
  memory: MemoryBudget,
): FitTier | undefined =>
  isCatalogManifest(manifest)
    ? fitTier({
        needMb: diffusionNeedMb(manifest, { ...chosen, [swap.role]: swap.variant }),
        ...memory,
      })
    : undefined;
