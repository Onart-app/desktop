import type { ActDownloadKind, ActDownloadLabel } from '@onart/contracts';
import type { DownloadProgress } from './download-ports.ts';

/** One file an act needs (an installer, an engine archive, a llama.cpp zip): pinned by its URL, size and sha256. */
export interface ActFile {
  /** The act it is for: its row's kind in «Завантаження». */
  readonly kind: ActDownloadKind;
  /** What the file is, as its row names it. */
  readonly label: ActDownloadLabel;
  readonly url: string;
  /** The pinned sha256: the downloader checks it, and with the URL it is the file's identity on the chain. */
  readonly sha256: string;
  /** The pinned size in bytes. */
  readonly bytes: number;
  /** The plain file name it lands under in the act's work folder. */
  readonly name: string;
  /** What the file belongs to (one release, one engine build): the files of one owner are one download, whose `run` the rows say. */
  readonly owner: string;
  /** Headers its requests carry besides the downloader's own (a release asset's `Accept`). */
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

/** What an act asks of its file source. */
export interface ActFilesRequest {
  readonly files: readonly ActFile[];
  /** The act's work folder: every file lands in it under its `name`, never in a model root. */
  readonly folder: string;
  /** The act's own cancel: it stops the act's rows. */
  readonly signal?: AbortSignal | undefined;
  /**
   * The act keeps nothing of a file it did not get: after a stop or a failure no `.part` of its files stays (the update). Absent, a
   * stopped file keeps its `.part`, which the next try resumes (the downloader's own rule).
   */
  readonly discard?: boolean | undefined;
  /** How far each file is (`index` into `files`), throttled by the downloader. */
  readonly onProgress?: ((index: number, progress: DownloadProgress) => void) | undefined;
}

/** A file that lies in the act's work folder, checked. */
export interface ActFileLanded {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

/**
 * Where an act gets the files it needs from the network: the studio's one download chain, so each file is a row of «Завантаження» with
 * its progress and its stop, and goes before every catalog file still waiting. `fetch` resolves when every file lies in the work folder,
 * size and sha256 checked, in the order of `files`. A file already on the chain (the same URL and sha256) is awaited, never fetched twice.
 * When one file fails or the signal aborts, the act's other files stop (and with `discard` no `.part` of them stays).
 *
 * @throws {AppError} `CANCELLED` when the signal aborted or a row of the act was stopped; else the downloader's failure (`details.reason`
 * `low-disk`, `network`, `http`, `integrity`, `io`), with the downloader's details.
 */
export interface ActFiles {
  fetch(request: ActFilesRequest): Promise<readonly ActFileLanded[]>;
}
