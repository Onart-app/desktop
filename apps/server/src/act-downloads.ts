import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

import { DownloadQueue } from './model-download-queue.ts';

import type { DownloadChain } from './download-space.ts';
import type {
  OrderedDownload,
  QueueEntry,
  QueueFailure,
  QueueState,
} from './model-download-queue.ts';
import type {
  ActDownloadEvent,
  ActDownloadKind,
  ActDownloadLabel,
  ActiveDownload,
} from '@onart/contracts';
import type {
  ActFile,
  ActFileLanded,
  ActFiles,
  ActFilesRequest,
  DownloadProgress,
  EventBus,
} from '@onart/core';
import type { Logger } from 'pino';

/** What the queue keeps of an act's file for its rows and events. */
interface ActMeta {
  readonly kind: ActDownloadKind;
  readonly label: ActDownloadLabel;
  readonly name: string;
  readonly owner: string;
  readonly sha256: string;
}

/** How a file of the chain ended, as an act awaits it. */
type ActEnd =
  | { readonly state: 'downloaded' }
  | { readonly state: 'failed'; readonly error: AppError | undefined }
  | { readonly state: 'cancelled' };

/** The event of each act's rows. */
const EVENT_OF = {
  update: 'update.download',
  engine: 'engine.download',
  llama: 'llama.download',
} as const satisfies Record<ActDownloadKind, string>;

/** A file's identity on the chain: its pinned URL and sha256, so one file is never fetched twice. */
const keyOf = (file: Pick<ActFile, 'url' | 'sha256'>): string => `${file.url}\u0000${file.sha256}`;

const cancelledError = (): AppError => new AppError('CANCELLED', 'the download was stopped');

/** The acts' files on the studio's download chain: their rows, their events and the file source the acts await. */
export interface ActDownloads {
  /** The port the update, the engine's install and llama.cpp's install get their files through. */
  readonly files: ActFiles;
  /** The acts' files queued or downloading, with their place on the chain (`models.downloads`). */
  downloads(): OrderedDownload[];
  /** Studio shutdown: the acts' files stop, every act awaiting one hears `CANCELLED`; nothing is published after. */
  stop(): Promise<void>;
}

/** What {@link makeActDownloads} is built from. */
export interface ActDownloadsContext {
  readonly chain: DownloadChain;
  readonly bus: Pick<EventBus, 'publish'>;
  readonly log: Logger;
}

/** The acts awaiting the files in flight: an end and the progress listeners of each, by key, and the failures they hear. */
interface Waiters {
  readonly ends: Map<string, ((end: ActEnd) => void)[]>;
  readonly progress: Map<string, ((update: DownloadProgress) => void)[]>;
  readonly errors: Map<string, AppError | undefined>;
}

/** The queue and its waiters: what a fetch works on. */
interface ActQueue {
  readonly queue: DownloadQueue<ActMeta>;
  readonly waiters: Waiters;
  /**
   * The stops still under way of a cut fetch, by file key: until its cut download has ended and its `.part` is gone, a new ask for the
   * same file would hear that download's end as its own, or have its `.part` removed under it.
   */
  readonly clearing: Map<string, Promise<void>>;
}

/** The event of one entry in its state. */
const eventOf = (
  queue: DownloadQueue<ActMeta>,
  entry: QueueEntry<ActMeta>,
  state: QueueState,
  error: QueueFailure | undefined,
): ActDownloadEvent => ({
  sha256: entry.meta.sha256,
  label: entry.meta.label,
  name: entry.meta.name,
  state,
  received: entry.received,
  total: entry.total,
  percent: entry.percent,
  ...(error === undefined ? {} : { error }),
  run: queue.runOf(entry),
});

/** Tells the waiters of `key` how its file ended, once. */
const settle = (waiters: Waiters, key: string, end: ActEnd): void => {
  const ends = waiters.ends.get(key) ?? [];
  waiters.ends.delete(key);
  waiters.progress.delete(key);
  waiters.errors.delete(key);
  for (const told of ends) told(end);
};

/** Tells the acts awaiting the entry what its state means to them: progress, or its end. */
const tell = (waiters: Waiters, entry: QueueEntry<ActMeta>, state: QueueState): void => {
  if (state === 'downloading') {
    const update = { received: entry.received, total: entry.total, percent: entry.percent };
    for (const told of waiters.progress.get(entry.key) ?? []) told(update);
  } else if (state === 'failed') {
    settle(waiters, entry.key, { state, error: waiters.errors.get(entry.key) });
  } else if (state !== 'queued') {
    settle(waiters, entry.key, { state });
  }
};

/** The end of the file `key`, told to this act; `onProgress` hears its bytes meanwhile. */
const awaitEnd = (
  waiters: Waiters,
  key: string,
  onProgress?: (update: DownloadProgress) => void,
): Promise<ActEnd> =>
  new Promise<ActEnd>((resolve) => {
    waiters.ends.set(key, [...(waiters.ends.get(key) ?? []), resolve]);
    if (onProgress !== undefined) {
      waiters.progress.set(key, [...(waiters.progress.get(key) ?? []), onProgress]);
    }
  });

/** Resolves with undefined once every file landed, or with the first end that is not a landing (`cancelled` on an abort). */
const firstMiss = (ends: readonly Promise<ActEnd>[], signal: AbortSignal | undefined) =>
  new Promise<ActEnd | undefined>((resolve) => {
    let left = ends.length;
    if (left === 0) resolve(undefined);
    for (const end of ends) {
      void end.then((got) => {
        if (got.state !== 'downloaded') resolve(got);
        else if (--left === 0) resolve(undefined);
      });
    }
    signal?.addEventListener(
      'abort',
      () => {
        resolve({ state: 'cancelled' });
      },
      { once: true },
    );
  });

/** The act's files as queue files: each lands in the work folder under its name, pinned by its URL, size and sha256. */
const queueFilesOf = (files: readonly ActFile[], folder: string) =>
  files.map((file) => ({
    key: keyOf(file),
    meta: {
      kind: file.kind,
      label: file.label,
      name: file.name,
      owner: file.owner,
      sha256: file.sha256,
    },
    source: { url: file.url, bytes: file.bytes, sha256: file.sha256, folder: '', file: file.name },
    root: folder,
    headers: file.headers,
  }));

/**
 * Stops the act's files still on the chain and, with `discard`, removes every `.part` they left in the work folder. Each file's key is
 * held in `clearing` meanwhile, so a fetch of the same file waits for it.
 */
const clear = async (
  { queue, clearing }: ActQueue,
  { files, folder, discard = false }: ActFilesRequest,
): Promise<void> => {
  const done = (async () => {
    await Promise.all(files.map((file) => queue.cancelOne(keyOf(file))));
    if (discard) {
      await Promise.all(
        files.map((file) => rm(join(folder, `${file.name}.part`), { force: true })),
      );
    }
  })();
  // the waiting fetch only needs to know it ended: its failure is this fetch's to throw
  const held = done.catch(() => undefined);
  for (const file of files) clearing.set(keyOf(file), held);
  try {
    await done;
  } finally {
    for (const file of files) {
      if (clearing.get(keyOf(file)) === held) clearing.delete(keyOf(file));
    }
  }
};

/** One act's fetch: see {@link ActFiles.fetch}. */
const fetchFiles = async (
  acts: ActQueue,
  request: ActFilesRequest,
): Promise<readonly ActFileLanded[]> => {
  const { files, folder, signal, onProgress } = request;
  const cut = (): boolean => signal?.aborted === true || acts.queue.stopped;
  if (cut()) {
    throw cancelledError();
  }
  await mkdir(folder, { recursive: true });
  // a cut fetch of the same file ends first: its download's end and its `.part` cleanup are its own, never this ask's
  await Promise.all(files.flatMap((file) => acts.clearing.get(keyOf(file)) ?? []));
  if (cut()) {
    throw cancelledError();
  }
  const ends = files.map((file, index) =>
    awaitEnd(
      acts.waiters,
      keyOf(file),
      onProgress === undefined
        ? undefined
        : (update) => {
            onProgress(index, update);
          },
    ),
  );
  acts.queue.enqueue(queueFilesOf(files, folder));
  const miss = await firstMiss(ends, signal);
  if (miss === undefined) {
    return files.map((file) => ({
      path: join(folder, file.name),
      bytes: file.bytes,
      sha256: file.sha256,
    }));
  }
  await clear(acts, request);
  throw miss.state === 'failed'
    ? (miss.error ?? new AppError('INTERNAL', 'the download failed'))
    : cancelledError();
};

/** The row of an entry as `models.downloads` lists it. */
const activeOf = (queue: DownloadQueue<ActMeta>, entry: QueueEntry<ActMeta>): ActiveDownload => ({
  catalog: entry.meta.kind,
  sha256: entry.meta.sha256,
  label: entry.meta.label,
  name: entry.meta.name,
  state: entry.state,
  received: entry.received,
  total: entry.total,
  percent: entry.percent,
  run: queue.runOf(entry),
});

/**
 * The acts' queue on the studio's one chain: an act hands over its files, each becomes a row of «Завантаження» (`update.download`,
 * `engine.download`, `llama.download` events, `models.downloads`) that goes before every catalog file still waiting, and the act awaits
 * them. A file already on the chain is awaited, never queued twice. When one file fails or the act is cancelled, its other files stop;
 * an act that keeps nothing (`discard`) has every `.part` of them removed, else they stay for the next try to resume.
 */
export const makeActDownloads = ({ chain, bus, log }: ActDownloadsContext): ActDownloads => {
  const waiters: Waiters = { ends: new Map(), progress: new Map(), errors: new Map() };
  const queue: DownloadQueue<ActMeta> = new DownloadQueue<ActMeta>({
    run: chain.run,
    nextOrder: chain.next,
    log,
    what: 'act file',
    first: true,
    ownerOf: (meta) => `${meta.kind}\u0000${meta.owner}`,
    onFailed: (entry, error) => {
      waiters.errors.set(entry.key, error);
    },
    publish: (entry, state, error) => {
      bus.publish({ type: EVENT_OF[entry.meta.kind], data: eventOf(queue, entry, state, error) });
      tell(waiters, entry, state);
    },
  });
  const acts: ActQueue = { queue, waiters, clearing: new Map() };
  return {
    files: { fetch: (request) => fetchFiles(acts, request) },
    downloads: () =>
      queue.entries().map((entry) => ({ order: entry.order, download: activeOf(queue, entry) })),
    stop: async () => {
      await queue.stop();
      // nothing is published after a stop: the acts still awaiting a file hear it ended
      for (const key of [...waiters.ends.keys()]) settle(waiters, key, { state: 'cancelled' });
    },
  };
};
