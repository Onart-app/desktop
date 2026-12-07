import type { FolderFact, FoldersStatus, PathsInForce } from '@onart/contracts';
import type { Clock } from '../../system/index.ts';
import type { FolderMeter } from './ports.ts';

/** The folders the section shows. */
export type FolderKey = 'gallery' | 'models' | 'engine';

/**
 * How soon a folder that changed may be weighed again: a gallery that grows frame by frame is not walked at each one. A figure
 * that was marked changed is weighed at the first call after this long since the last weighing.
 */
export const FOLDER_REWEIGH_MS = 60_000;

/** What {@link makeFolderFacts} needs. */
export interface FolderFactsDeps {
  readonly meter: FolderMeter;
  readonly clock: Clock;
  /** The folders in force now (the settings' `pathsInForce`), read at each call. */
  readonly folders: () => PathsInForce;
  /** The data folder in force now (the config's `dataDir`), read at each call: its free room is told, it is never weighed. */
  readonly dataDir: () => string;
  /** A weighing ended: clients should read the folders again. */
  readonly onWeighed: () => void;
  /** A weighing that failed unexpectedly; the folder keeps its previous figure and is tried again later. */
  readonly onError: (error: unknown) => void;
}

/** The folders at rest: what lies in each and the room on its drive. */
export interface FolderFacts {
  /**
   * The folders now. The free room is read at the call; the bytes are the last weighing's, and a folder with none yet, or
   * changed since, is weighed in the background (never awaited here): its figure is `null` until the first weighing ends,
   * the previous one meanwhile, and {@link FolderFactsDeps.onWeighed} tells when the new one is there.
   */
  read(): Promise<FoldersStatus>;
  /** The folder's files changed: it is weighed again at the next call, no sooner than {@link FOLDER_REWEIGH_MS} after the last. */
  changed(key: FolderKey): void;
  /** Stops the weighing that runs and waits for it. */
  stop(): Promise<void>;
}

/** What is kept of one folder between calls. */
interface Figure {
  /** The folder it was weighed at: a folder moved is another folder. */
  readonly path: string;
  bytes: number | null;
  /** When it was last weighed (ms), if ever. */
  weighedAt: number | undefined;
  /** Its files changed since its weighing began, or it was never weighed. */
  stale: boolean;
  /** Queued or walking now. */
  queued: boolean;
}

/**
 * The folders section's facts at rest. Sizes are never worked out for the call that asks: a figure is kept per folder until it
 * is marked changed, and a folder without a current figure is walked in the background, one folder at a time, and announced when
 * done. The free room is a cheap read of the drive and is live.
 */
export const makeFolderFacts = (deps: FolderFactsDeps): FolderFacts => {
  const figures = new Map<FolderKey, Figure>();
  const stopping = new AbortController();
  let lane: Promise<unknown> = Promise.resolve();

  const weigh = async (figure: Figure): Promise<void> => {
    figure.stale = false;
    let weighed = false;
    try {
      figure.bytes = (await deps.meter.weigh(figure.path, stopping.signal)) ?? null;
      weighed = true;
    } catch (error) {
      if (!stopping.signal.aborted) {
        figure.stale = true;
        deps.onError(error);
      }
    }
    figure.weighedAt = deps.clock.now().getTime();
    figure.queued = false;
    if (weighed) {
      deps.onWeighed();
    }
  };

  /** The figure of a folder; a folder that is another one than last time starts a new figure. */
  const figureOf = (key: FolderKey, path: string): Figure => {
    const kept = figures.get(key);
    if (kept?.path === path) {
      return kept;
    }
    const fresh: Figure = { path, bytes: null, weighedAt: undefined, stale: true, queued: false };
    figures.set(key, fresh);
    return fresh;
  };

  const due = (figure: Figure): boolean =>
    figure.stale &&
    !figure.queued &&
    (figure.weighedAt === undefined ||
      deps.clock.now().getTime() - figure.weighedAt >= FOLDER_REWEIGH_MS);

  const factOf = async (key: FolderKey, path: string): Promise<FolderFact> => {
    const figure = figureOf(key, path);
    if (due(figure)) {
      figure.queued = true;
      lane = lane
        .then(() => (stopping.signal.aborted ? undefined : weigh(figure)))
        .catch(deps.onError); // a failure of the announcement must not stop the lane
    }
    return { path, bytes: figure.bytes, free: (await deps.meter.freeBytes(path)) ?? null };
  };

  return {
    read: async () => {
      const { gallery, models, engine } = deps.folders();
      const dataDir = deps.dataDir();
      if (models === undefined) {
        figures.delete('models');
      }
      const [galleryFact, modelsFact, engineFact] = await Promise.all([
        factOf('gallery', gallery),
        models === undefined ? undefined : factOf('models', models),
        factOf('engine', engine),
      ]);
      return {
        gallery: galleryFact,
        ...(modelsFact === undefined ? {} : { models: modelsFact }),
        engine: engineFact,
        data: { path: dataDir, free: (await deps.meter.freeBytes(dataDir)) ?? null },
      };
    },
    changed: (key) => {
      const figure = figures.get(key);
      if (figure !== undefined) {
        figure.stale = true;
      }
    },
    stop: async () => {
      stopping.abort();
      await lane;
    },
  };
};
