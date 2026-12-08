import { AppError, sourceFileName } from '@onart/contracts';

import type { DownloadItem, DownloadProgress, ModelDownloader } from './download-ports.ts';

/** What happened to one queued file. */
export interface DownloadOutcome {
  /** The file name (the source URL's last segment). */
  readonly file: string;
  readonly status: 'downloaded' | 'failed' | 'cancelled';
  /** The sha256 of the file that landed (`downloaded` only). */
  readonly sha256?: string;
  /** Present when `status` is `failed`. */
  readonly error?: AppError;
}

/** The queue's report: one outcome per requested item, in order. */
export interface DownloadModelsResult {
  readonly outcomes: readonly DownloadOutcome[];
  /** True when the signal aborted the queue; the files not yet done are `cancelled`. */
  readonly cancelled: boolean;
}

/** A queue of files to download. */
export interface DownloadModelsRequest {
  readonly items: readonly DownloadItem[];
  readonly signal?: AbortSignal;
  /** Throttled by the downloader; `index` is the item's position in `items`. */
  readonly onProgress?: (index: number, progress: DownloadProgress) => void;
  /** Called after each file, whatever its outcome. */
  readonly onFile?: (index: number, outcome: DownloadOutcome) => void;
  /**
   * The files of an act that awaits them (the update, an engine install): they go before every catalog file still waiting, in the
   * order the acts asked; the file that runs is never cut for them.
   */
  readonly first?: boolean;
}

/** Downloads the requested files one after another. */
export type DownloadModels = (request: DownloadModelsRequest) => Promise<DownloadModelsResult>;

const asAppError = (error: unknown): AppError =>
  error instanceof AppError
    ? error
    : new AppError('INTERNAL', error instanceof Error ? error.message : 'Download failed', {
        cause: error,
      });

/** One request on the chain: its outcomes by index, and how it ends. */
interface Batch {
  readonly request: DownloadModelsRequest;
  readonly outcomes: (DownloadOutcome | undefined)[];
  left: number;
  /** The request failed in a caller's callback: its other files are dropped. */
  failed: boolean;
  readonly resolve: (result: DownloadModelsResult) => void;
  readonly reject: (error: unknown) => void;
}

/** One file of a batch waiting its turn. */
interface Task {
  readonly batch: Batch;
  readonly index: number;
}

/** The files waiting on the chain: an act's first, then the rest, each list in the order asked. */
interface Waiting {
  readonly firsts: Task[];
  readonly rest: Task[];
}

/** The file name of a task's item. */
const fileOf = (task: Task): string => {
  const item = task.batch.request.items[task.index];
  return item === undefined ? '' : sourceFileName(item.source);
};

/** Answers the batch once every file of it has an outcome. */
const settle = (batch: Batch): void => {
  if (batch.left === 0 && !batch.failed) {
    batch.resolve({
      outcomes: batch.outcomes.filter((outcome) => outcome !== undefined),
      cancelled: batch.request.signal?.aborted === true,
    });
  }
};

/** Takes the batch's waiting files off the chain. */
const drop = (waiting: Waiting, batch: Batch): void => {
  for (const list of [waiting.firsts, waiting.rest]) {
    for (let at = list.length - 1; at >= 0; at -= 1) {
      if (list[at]?.batch === batch) list.splice(at, 1);
    }
  }
};

/** Records one file's outcome and tells the caller; a caller's callback that throws fails its batch and drops its other files. */
const finish = (waiting: Waiting, task: Task, outcome: DownloadOutcome): void => {
  const { batch, index } = task;
  if (batch.failed || batch.outcomes[index] !== undefined) {
    return;
  }
  batch.outcomes[index] = outcome;
  batch.left -= 1;
  try {
    batch.request.onFile?.(index, outcome);
  } catch (error) {
    batch.failed = true;
    drop(waiting, batch);
    batch.reject(error);
    return;
  }
  settle(batch);
};

/** The waiting files of an aborted batch end `cancelled` now, in their order: none waits for the chain to reach it. */
const cancelWaiting = (waiting: Waiting, batch: Batch): void => {
  const held = [...waiting.firsts, ...waiting.rest]
    .filter((task) => task.batch === batch)
    .sort((a, b) => a.index - b.index);
  drop(waiting, batch);
  for (const task of held) {
    finish(waiting, task, { file: fileOf(task), status: 'cancelled' });
  }
};

/** Downloads one file of a batch and records how it ended. */
const runTask = async (
  downloader: ModelDownloader,
  waiting: Waiting,
  task: Task,
): Promise<void> => {
  const item = task.batch.request.items[task.index];
  if (item === undefined) {
    return;
  }
  const file = sourceFileName(item.source);
  const { signal, onProgress } = task.batch.request;
  if (signal?.aborted === true) {
    finish(waiting, task, { file, status: 'cancelled' });
    return;
  }
  try {
    const landed = await downloader.download({
      ...item,
      ...(signal === undefined ? {} : { signal }),
      onProgress: (progress) => onProgress?.(task.index, progress),
    });
    finish(waiting, task, { file, status: 'downloaded', sha256: landed.sha256 });
  } catch (error) {
    const failure = asAppError(error);
    finish(
      waiting,
      task,
      failure.code === 'CANCELLED'
        ? { file, status: 'cancelled' }
        : { file, status: 'failed', error: failure },
    );
  }
};

/** Watches the batch's signal: an abort ends its waiting files at once. One turn later, so the caller holds the answer first. */
const watch = (waiting: Waiting, batch: Batch, start: () => void): void => {
  const { signal } = batch.request;
  void Promise.resolve().then(() => {
    if (signal?.aborted === true) {
      cancelWaiting(waiting, batch);
    } else {
      signal?.addEventListener(
        'abort',
        () => {
          cancelWaiting(waiting, batch);
        },
        { once: true },
      );
    }
    settle(batch);
    start();
  });
};

/**
 * The model-download queue: files go one at a time (one disk, one connection, a
 * clear progress line). A file that fails is reported and the queue goes on; an abort stops
 * the queue and marks the unfinished files `cancelled` at once (the interrupted `.part` stays on disk
 * for the next run). Nothing here retries: the downloader does that inside one file. All calls
 * share one chain, so two runs at once (the PC and the phone both press "Download all") queue
 * up instead of writing the same `.part`. Files wait in the order they were asked for; the files of a
 * request marked `first` (an act's) go before every other waiting file.
 */
export const makeDownloadModels = (deps: { downloader: ModelDownloader }): DownloadModels => {
  const waiting: Waiting = { firsts: [], rest: [] };
  const next = (): Task | undefined => waiting.firsts.shift() ?? waiting.rest.shift();
  let pumping = false;
  const pump = async (): Promise<void> => {
    if (pumping) {
      return;
    }
    pumping = true;
    try {
      for (let task = next(); task !== undefined; task = next()) {
        await runTask(deps.downloader, waiting, task);
      }
    } finally {
      pumping = false;
    }
  };
  return (request) =>
    new Promise<DownloadModelsResult>((resolve, reject) => {
      const batch: Batch = {
        request,
        outcomes: request.items.map(() => undefined),
        left: request.items.length,
        failed: false,
        resolve,
        reject,
      };
      const list = request.first === true ? waiting.firsts : waiting.rest;
      list.push(...request.items.map((_, index) => ({ batch, index })));
      watch(waiting, batch, () => void pump());
    });
};
