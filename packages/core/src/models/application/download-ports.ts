import type { ModelSource } from '@onart/contracts';

/** How far one file is: what the downloader reports, throttled. */
export interface DownloadProgress {
  /** Bytes on disk so far (a resumed download starts at the `.part`'s size). */
  readonly received: number;
  /** The file's full size, from the pinned source. */
  readonly total: number;
  /** `received / total` as a whole percent, 0–100. */
  readonly percent: number;
}

/**
 * What a download is checked against: a `ModelSource` (size and sha256), or, where a source gives no sha256, the git blob id of the file
 * (sha1 of `blob <size>`, a NUL byte and the bytes: a GitHub tree, a small Hugging Face file). One of the two is given; the downloader
 * reads the sha256 of what it fetched either way and reports it. `file` is the name to save it as when the URL does not end in it (a
 * Civitai download, `/api/download/models/<version id>`); absent, the URL's last segment is (`sourceFileName`).
 */
export type DownloadSource = Omit<ModelSource, 'sha256'> & {
  readonly sha256?: string | undefined;
  readonly gitBlob?: string | undefined;
  readonly file?: string | undefined;
};

/** One file to download: a pinned source into a model root. */
export interface DownloadItem {
  readonly source: DownloadSource;
  /** The model root to write into; the file lands in `<root>/<source.folder>/<name>`. */
  readonly root: string;
  /**
   * Set for a newer revision of a file that is installed under the same path. The downloader then fetches and verifies the file
   * beside the old one (its `.part`) and, only then, calls this to make room: it moves the old file aside and answers how to put
   * it back. If the room cannot be made (it throws) or the new file cannot be moved into place, the old file stays or is put back;
   * a failed or cancelled download never touches it.
   */
  readonly makeRoom?: () => Promise<() => Promise<void>>;
  /**
   * Headers this file's requests carry besides the downloader's own: a release asset's API address answers the bytes only to
   * `Accept: application/octet-stream`. Absent for a catalog file.
   */
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

/** A download of one file. */
export interface ModelDownloadRequest extends DownloadItem {
  /** Stops the transfer within about two seconds and keeps the `.part`. */
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: DownloadProgress) => void;
}

/** What a finished download reports. */
export interface DownloadedFile {
  /** The installed file. */
  readonly path: string;
  readonly bytes: number;
  /** Bytes reused from an earlier `.part` (0 for a fresh or restarted download). */
  readonly resumedFrom: number;
  /** The sha256 of the installed file, as read while it was fetched. */
  readonly sha256: string;
}

/**
 * Downloads one pinned source file into a model root, resumes a `.part`, verifies size and
 * sha256 itself and installs without overwriting (infra: `makeModelDownloader`).
 *
 * @throws {AppError} with a `reason` in `details`: `CONFLICT` (`exists`, `low-disk`),
 * `NOT_FOUND` (`http`), `INTERNAL` (`network`, `http`, `integrity`, `io`), `CANCELLED`.
 */
export interface ModelDownloader {
  download(request: ModelDownloadRequest): Promise<DownloadedFile>;
}
