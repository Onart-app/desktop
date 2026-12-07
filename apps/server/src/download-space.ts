import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { freeBytesAt, makeDiskProbe, makeModelDownloader } from '@onart/infra';
import { conflictRefusal, makeDownloadModels } from '@onart/core';

import type { DownloadModels } from '@onart/core';

/** The disk probe the downloads ask for free space. */
export type DiskProbe = ReturnType<typeof makeDiskProbe>;

/**
 * The one download chain of the studio: core's one-file-at-a-time queue over infra's downloader and the
 * disk probe it checks space with. Model files and LoRAs both run on it, so there is one writer and one network pipe.
 */
export interface DownloadChain {
  run: DownloadModels;
  disk: DiskProbe;
  /** The place of the next file to join any queue on this chain: the one counter that orders the files of every catalog. */
  next: () => number;
}

/** What a test may replace in the downloader: its `fetch`, the disk probe, the retry knobs. */
export type DownloaderOverrides = Partial<Parameters<typeof makeModelDownloader>[0]>;

/** Builds the studio's download chain; `overrides` are a test's `fetch`, disk probe and retry knobs. */
export const buildDownloadChain = (overrides: DownloaderOverrides = {}): DownloadChain => {
  const disk = overrides.disk ?? makeDiskProbe();
  let order = 0;
  return {
    disk,
    next: () => order++,
    run: makeDownloadModels({ downloader: makeModelDownloader({ ...overrides, disk }) }),
  };
};

/** A file still to download: where it goes under a root, its name and size. */
export interface WantedBytes {
  readonly folder: string;
  readonly name: string;
  readonly bytes: number;
}

/** Bytes of the `.part` an earlier try left (the downloader's `<name>.part`); 0 when there is none. */
const partBytes = async (root: string, file: WantedBytes): Promise<number> =>
  stat(join(root, ...file.folder.split('/'), `${file.name}.part`)).then(
    (info) => info.size,
    () => 0,
  );

/**
 * Refuses before any file starts when the volume that holds `root` cannot hold what is still to come
 * (the files' sizes less any `.part` an earlier try left).
 * @throws {AppError} `CONFLICT` with `details.reason` `low-disk` (`needBytes`, `freeBytes`).
 */
export const ensureSpace = async (
  disk: DiskProbe,
  root: string,
  files: readonly WantedBytes[],
): Promise<void> => {
  const parts = await Promise.all(files.map((file) => partBytes(root, file)));
  const need = files.reduce((sum, file, i) => sum + Math.max(0, file.bytes - (parts[i] ?? 0)), 0);
  const free = await freeBytesAt(disk, root);
  if (free !== undefined && free < need) {
    throw conflictRefusal(
      'low-disk',
      `Not enough free space for the download: ${(need / 1024 ** 3).toFixed(1)} GiB needed, ${(free / 1024 ** 3).toFixed(1)} GiB free`,
      { needBytes: need, freeBytes: free },
    );
  }
};

/**
 * Refuses a new download once the studio is stopping: its queue accepts no new batch, and the database closes next.
 * @throws {AppError} `CONFLICT` with `details.reason` `stopping`.
 */
export const refuseWhenStopping = (queue: { readonly stopped: boolean }): void => {
  if (queue.stopped) {
    throw conflictRefusal('stopping', 'The studio is stopping');
  }
};
