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
}

/** Downloads the requested files one after another. */
export type DownloadModels = (request: DownloadModelsRequest) => Promise<DownloadModelsResult>;

const asAppError = (error: unknown): AppError =>
  error instanceof AppError
    ? error
    : new AppError('INTERNAL', error instanceof Error ? error.message : 'Download failed', {
        cause: error,
      });

/**
 * The model-download queue: files go one at a time (one disk, one connection, a
 * clear progress line). A file that fails is reported and the queue goes on; an abort stops
 * the queue and marks the unfinished files `cancelled` (the interrupted `.part` stays on disk
 * for the next run). Nothing here retries: the downloader does that inside one file. All calls
 * share one chain, so two runs at once (the PC and the phone both press "Download all") queue
 * up instead of writing the same `.part`.
 */
export const makeDownloadModels = (deps: { downloader: ModelDownloader }): DownloadModels => {
  let chain: Promise<unknown> = Promise.resolve();
  return (request) => {
    const run = chain.then(() => runQueue(deps.downloader, request));
    chain = run.catch(() => undefined);
    return run;
  };
};

const runQueue = async (
  downloader: ModelDownloader,
  { items, signal, onProgress, onFile }: DownloadModelsRequest,
): Promise<DownloadModelsResult> => {
  const outcomes: DownloadOutcome[] = [];
  const finish = (index: number, outcome: DownloadOutcome): void => {
    outcomes.push(outcome);
    onFile?.(index, outcome);
  };
  for (const [index, item] of items.entries()) {
    const file = sourceFileName(item.source);
    if (signal?.aborted === true) {
      finish(index, { file, status: 'cancelled' });
      continue;
    }
    try {
      const landed = await downloader.download({
        ...item,
        ...(signal === undefined ? {} : { signal }),
        onProgress: (progress) => onProgress?.(index, progress),
      });
      finish(index, { file, status: 'downloaded', sha256: landed.sha256 });
    } catch (error) {
      const failure = asAppError(error);
      finish(
        index,
        failure.code === 'CANCELLED'
          ? { file, status: 'cancelled' }
          : { file, status: 'failed', error: failure },
      );
    }
  }
  return { outcomes, cancelled: signal?.aborted === true };
};
