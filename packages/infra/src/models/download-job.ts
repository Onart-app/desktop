import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat, unlink } from 'node:fs/promises';

import { codeOf, failure, messageOf } from './download-errors.ts';

import type { DiskProbe, DownloadSource } from '@onart/core';
import type { Hash } from 'node:crypto';

/** The dependencies of a download with their defaults filled in. */
export interface JobDeps {
  readonly disk: DiskProbe;
  readonly fetch: typeof fetch;
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly rename: (from: string, to: string) => Promise<void>;
  readonly maxAttempts: number;
  readonly retryBaseMs: number;
  /** The `Authorization` value the first request to `url` carries, or none (a gated Hugging Face file with a stored token). */
  readonly authorize?: ((url: string) => string | undefined) | undefined;
  /** Headers every request carries besides the ones the transfer sets itself. */
  readonly headers: Readonly<Record<string, string>>;
}

/** What one download keeps between attempts: the running hashes of the `.part`'s bytes (the git blob hash only for a source that names one). */
export interface PartState {
  hash: Hash;
  blob: Hash | undefined;
  /** How many bytes `hash` has seen; equals the `.part`'s size when the two are in step. */
  length: number;
}

/** Everything one `download` call shares between its steps. */
export interface Job {
  readonly deps: JobDeps;
  readonly source: DownloadSource;
  readonly name: string;
  /** The models folder the file goes into. */
  readonly root: string;
  readonly dir: string;
  readonly target: string;
  readonly part: string;
  readonly signal: AbortSignal | undefined;
  /** Makes room for the file at `target` when it is a newer revision of an installed one (`DownloadItem.makeRoom`). */
  readonly makeRoom?: (() => Promise<() => Promise<void>>) | undefined;
  readonly state: PartState;
  /** Bytes of an earlier `.part` that the result may claim as reused; 0 after a restart. */
  reused: number;
  readonly report: (received: number, total: number) => void;
}

const GIB = 1024 ** 3;

/**
 * The size of a file, 0 when it is missing. Only a missing file reads as 0: a stat that failed for another reason (a scanner
 * holding it, a disk error) says nothing about the bytes on disk, and a transfer that took it for an empty file would append
 * to them.
 * @throws {AppError} `INTERNAL` (`io`) for a stat that failed for any other reason.
 */
export const sizeOf = async (path: string): Promise<number> =>
  stat(path).then(
    (info) => info.size,
    (error: unknown) => {
      if (codeOf(error) === 'ENOENT') {
        return 0;
      }
      throw failure('INTERNAL', `Could not read the size of ${path}: ${messageOf(error)}`, {
        reason: 'io',
        cause: error,
        details: { code: codeOf(error) },
      });
    },
  );

/** A git blob hash that has seen nothing yet but its header: `blob <size>`, a NUL byte. */
const blobHash = (bytes: number): Hash => createHash('sha1').update(`blob ${String(bytes)}\u0000`);

/** The state of a `.part` the hashes have seen nothing of. */
export const freshState = (source: DownloadSource): PartState => ({
  hash: createHash('sha256'),
  blob: source.gitBlob === undefined ? undefined : blobHash(source.bytes),
  length: 0,
});

/** Restarts the running hashes of a `.part` that holds no bytes the hashes have seen. */
const resetHashes = (job: Job): void => {
  Object.assign(job.state, freshState(job.source));
};

/** Adds bytes to the running hashes and the count; the one place a chunk of the file is counted. */
export const hashed = (job: Job, bytes: Uint8Array): void => {
  job.state.hash.update(bytes);
  job.state.blob?.update(bytes);
  job.state.length += bytes.length;
};

/** Forgets the `.part` entirely: it is ours, and no longer trustworthy. */
export const discardPart = async (job: Job): Promise<void> => {
  resetHashes(job);
  job.reused = 0;
  await unlink(job.part).catch(() => undefined);
};

/** Brings the running hash in step with the `.part` on disk, re-reading the prefix if it must. */
export const syncHash = async (job: Job): Promise<void> => {
  const onDisk = await sizeOf(job.part);
  if (onDisk === job.state.length) {
    return;
  }
  resetHashes(job);
  if (onDisk > 0) {
    const prefix: AsyncIterable<Uint8Array> = createReadStream(job.part, { end: onDisk - 1 });
    for await (const chunk of prefix) {
      job.signal?.throwIfAborted();
      hashed(job, chunk);
    }
  }
};

/** Refuses before the first byte when the volume cannot hold what is still to come. */
export const ensureSpace = async (job: Job): Promise<void> => {
  const need = job.source.bytes - job.state.length;
  if (need <= 0) {
    return;
  }
  const usage = await job.deps.disk.usage(job.dir).catch((error: unknown) => {
    throw failure('INTERNAL', `Cannot read the free space for ${job.name}`, {
      reason: 'io',
      cause: error,
    });
  });
  if (usage.freeBytes < need) {
    throw failure(
      'CONFLICT',
      `Not enough free space for ${job.name}: ${(need / GIB).toFixed(1)} GiB needed, ${(usage.freeBytes / GIB).toFixed(1)} GiB free`,
      { reason: 'low-disk', details: { needBytes: need, freeBytes: usage.freeBytes } },
    );
  }
};
