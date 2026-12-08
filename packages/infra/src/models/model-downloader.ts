import { mkdir, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { AppError, sourceFileName } from '@onart/contracts';

import { abortError, cancelled, codeOf, failure, messageOf, Transient } from './download-errors.ts';
import { throttleDownloadProgress } from './download-progress.ts';
import { exists } from '../files/frame-files.ts';
import { ownedFolder, rmdirOwned } from '../files/owned-folder.ts';
import { discardPart, ensureSpace, freshState, sizeOf, syncHash } from './download-job.ts';
import { transfer } from './download-transfer.ts';
import { nodeFetch } from './node-fetch.ts';

import type { DiskProbe, DownloadedFile, ModelDownloader } from '@onart/core';
import type { Job } from './download-job.ts';

/** What `makeModelDownloader` needs; everything but `disk` has a default. */
export interface ModelDownloaderDeps {
  /** Free space of the target volume, asked before the first byte. */
  readonly disk: DiskProbe;
  /**
   * Defaults to `nodeFetch` (node:http(s) with a 16 MiB read-ahead: Node's own `fetch` held a far CDN to ~3 MB/s);
   * tests may pass their own.
   */
  readonly fetch?: typeof fetch;
  /** A millisecond clock for the progress throttle. Defaults to `Date.now`. */
  readonly now?: () => number;
  /** Waits `ms` and rejects when the signal aborts. Defaults to a real timer. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Moves the `.part` into place. Defaults to `fs.rename`. */
  readonly rename?: (from: string, to: string) => Promise<void>;
  /** Tries without progress per file for a network, 403 / 410 (expired link), 429 or 5xx failure (default 12, about seven minutes). */
  readonly maxAttempts?: number;
  /** The first retry delay; each next one doubles up to a minute (default 1000 ms). A `Retry-After` longer than that wins. */
  readonly retryBaseMs?: number;
  /**
   * The `Authorization` value for the request to a pinned URL (a stored token for Hugging Face), or `undefined` for none. It goes on the first
   * request only: a redirect to another origin never carries it. A 401 or 403 on a request that carried it stops the download as `denied`.
   */
  readonly authorize?: (url: string) => string | undefined;
  /**
   * Headers every request to a pinned URL carries besides the ones the downloader sets itself (`accept-encoding`, `range`,
   * `authorization`): the app's installer comes from a release asset's API address, which answers the bytes only to
   * `Accept: application/octet-stream`, and GitHub's API wants a `User-Agent`. Default none.
   */
  readonly headers?: Readonly<Record<string, string>>;
}

/** Tries to move a verified file into place while a scanner (Defender) may hold it. */
const RENAME_ATTEMPTS = 8;
const RENAME_DELAY_MS = 150;
/** With the doubling delay capped at {@link MAX_RETRY_DELAY_MS}, twelve tries wait about seven minutes: a router restart does not fail a queue. */
const DEFAULT_ATTEMPTS = 12;
const DEFAULT_RETRY_BASE_MS = 1000;
const MAX_RETRY_DELAY_MS = 60_000;
/** Codes of a rename that a scanner's lock can cause; any other code is final. */
const BUSY_CODES: ReadonlySet<string> = new Set(['EBUSY', 'EPERM']);

const sleepFor = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal === undefined) {
      setTimeout(resolve, ms);
      return;
    }
    if (signal.aborted) {
      reject(abortError(signal));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortError(signal));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });

/** Maps what `transfer` threw to a `Transient` to retry, or rethrows what must stop the download. */
const asTransient = (error: unknown, signal: AbortSignal | undefined): Transient => {
  if (error instanceof Transient) {
    return error;
  }
  if (error instanceof AppError || signal?.aborted === true) {
    throw error;
  }
  return new Transient('network', messageOf(error), { cause: error });
};

/** Downloads until the `.part` holds `source.bytes`, retrying and resuming on transient failures. */
const fill = async (job: Job): Promise<void> => {
  const { deps, signal, source } = job;
  let attempt = 0;
  while (job.state.length < source.bytes) {
    attempt += 1;
    const before = job.state.length;
    try {
      await transfer(job);
    } catch (error) {
      const transient = asTransient(error, signal);
      if (job.state.length > before) {
        attempt = 1; // the attempt moved forward: the limit counts drops without progress
      }
      if (attempt >= deps.maxAttempts) {
        throw failure('INTERNAL', `${job.name} could not be downloaded: ${transient.message}`, {
          reason: transient.reason,
          cause: transient,
          details: { attempts: attempt, status: transient.status },
        });
      }
      const backoff = Math.min(MAX_RETRY_DELAY_MS, deps.retryBaseMs * 2 ** (attempt - 1));
      await deps.sleep(Math.max(backoff, transient.retryAfterMs ?? 0), signal);
      await syncHash(job);
    }
  }
};

/** How the old file at the target comes back (the answer of `DownloadItem.makeRoom`). */
type PutBack = () => Promise<void>;

/**
 * Clears the way for the install: a file at the target is a conflict, unless the job is the newer revision of it (`makeRoom`), which
 * moves the old file aside, once. The verified `.part` stays if the room is refused: a later try installs it without fetching again.
 * @returns how to put the old file back, when it was moved aside.
 */
const clearTarget = async (
  job: Job,
  putBack: PutBack | undefined,
): Promise<PutBack | undefined> => {
  if (!(await exists(job.target))) {
    return putBack;
  }
  if (job.makeRoom === undefined || putBack !== undefined) {
    await unlink(job.part).catch(() => undefined); // our own temp file, of no use any more
    // something else took the place after the room was made: the old file goes back (if it cannot, its hold's undo window still has it)
    await putBack?.().catch(() => undefined);
    throw failure('CONFLICT', `${job.name} is already installed`, { reason: 'exists' });
  }
  return job.makeRoom();
};

/**
 * Moves the verified file into place without overwriting, retrying while something holds it. The old file of a newer revision
 * (`makeRoom`) is moved aside just before the move and put back if the move fails.
 */
const install = async (job: Job): Promise<void> => {
  const { deps, signal, part, target } = job;
  let putBack: PutBack | undefined;
  for (let attempt = 1; ; attempt += 1) {
    signal?.throwIfAborted();
    putBack = await clearTarget(job, putBack);
    try {
      await deps.rename(part, target);
      return;
    } catch (error) {
      const code = codeOf(error);
      if (code === undefined || !BUSY_CODES.has(code) || attempt >= RENAME_ATTEMPTS) {
        const restored = await putBack?.().then(
          () => true,
          () => false,
        );
        throw failure('INTERNAL', `Could not move ${job.name} into place: ${messageOf(error)}`, {
          reason: 'io',
          cause: error,
          details: { code, ...(restored === undefined ? {} : { restored }) },
        });
      }
      await deps.sleep(RENAME_DELAY_MS * attempt, signal);
    }
  }
};

/** Checks size and the hash the source names (its sha256, else its git blob id) of the finished `.part`; a failing one is deleted. Answers the sha256 read. */
const verify = async (job: Job): Promise<string> => {
  const actual = job.state.hash.digest('hex');
  const blob = job.state.blob?.digest('hex');
  const onDisk = await sizeOf(job.part);
  const named = job.source.gitBlob ?? job.source.sha256;
  const read = job.source.gitBlob === undefined ? actual : blob;
  if (onDisk !== job.source.bytes || named === undefined || read !== named) {
    await unlink(job.part).catch(() => undefined);
    throw failure('INTERNAL', `${job.name} failed verification and was not installed`, {
      reason: 'integrity',
      details: {
        expectedBytes: job.source.bytes,
        actualBytes: onDisk,
        expectedSha256: named,
        actualSha256: read,
      },
    });
  }
  return actual;
};

const run = async (job: Job): Promise<DownloadedFile> => {
  job.signal?.throwIfAborted();
  if (job.makeRoom === undefined && (await exists(job.target))) {
    await unlink(job.part).catch(() => undefined); // a leftover of ours next to an installed file
    throw failure('CONFLICT', `${job.name} is already installed`, { reason: 'exists' });
  }
  const created = await firstMissing(job.dir);
  await ownedFolder(job.root); // a models folder made now carries the marker; one that was there gets none
  await mkdir(job.dir, { recursive: true });
  try {
    if ((await sizeOf(job.part)) > job.source.bytes) {
      await discardPart(job);
    }
    await syncHash(job);
    job.reused = job.state.length;
    await ensureSpace(job);
    await fill(job);
    const sha256 = await verify(job);
    await install(job);
    return { path: job.target, bytes: job.source.bytes, resumedFrom: job.reused, sha256 };
  } catch (error) {
    await removeCreatedFolders(job.dir, created);
    throw error;
  }
};

/**
 * Removes the folders a failed download made for itself, deepest first, from `dir` up to `created` (the topmost one it made, none when
 * the folder was already there); a folder that holds anything (a resumable `.part` among it) stays, and so does everything above it.
 */
const removeCreatedFolders = async (dir: string, created: string | undefined): Promise<void> => {
  if (created === undefined) {
    return;
  }
  for (let folder = dir; ; folder = dirname(folder)) {
    try {
      await rmdirOwned(folder); // a models folder this download made holds its marker: that goes with it
    } catch {
      return; // not empty (a `.part` the next try resumes) or gone: nothing more is ours to remove
    }
    if (folder === created) {
      return;
    }
  }
};

/** The topmost folder of `dir` that is not there yet (the first one `mkdir` will make), `undefined` when `dir` exists. */
const firstMissing = async (dir: string): Promise<string | undefined> => {
  let missing: string | undefined;
  for (let folder = dir; !(await exists(folder)); folder = dirname(folder)) {
    missing = folder;
  }
  return missing;
};

/** Whether a source file name stays a plain name (no separators, not `.` or `..`). */
const isPlainName = (name: string): boolean => !/[/\\]/.test(name) && name !== '.' && name !== '..';

/** Fills in the defaults and the paths of one `download` call. */
const makeJob = (
  deps: ModelDownloaderDeps,
  {
    source,
    root,
    signal,
    makeRoom,
    onProgress,
    headers,
  }: Parameters<ModelDownloader['download']>[0],
): Job => {
  const name = sourceFileName(source);
  if (!isPlainName(name)) {
    throw failure('INTERNAL', `The file name ${name} is not a plain name`, { reason: 'io' });
  }
  const dir = join(root, ...source.folder.split('/'));
  const target = join(dir, name);
  return {
    deps: {
      disk: deps.disk,
      fetch: deps.fetch ?? nodeFetch,
      sleep: deps.sleep ?? sleepFor,
      rename: deps.rename ?? rename,
      maxAttempts: deps.maxAttempts ?? DEFAULT_ATTEMPTS,
      retryBaseMs: deps.retryBaseMs ?? DEFAULT_RETRY_BASE_MS,
      authorize: deps.authorize,
      headers: { ...deps.headers, ...headers },
    },
    source,
    name,
    root,
    dir,
    target,
    part: `${target}.part`,
    signal,
    makeRoom,
    state: freshState(source),
    reused: 0,
    report: throttleDownloadProgress(onProgress, deps.now ?? Date.now),
  };
};

/**
 * core's `ModelDownloader` over node:http(s) (`nodeFetch`) and node:fs. One file per call, into
 * `<root>/<source.folder>/<name>`: bytes go to `<name>.part`; a later call (or a retry inside this
 * one) resumes with `Range: bytes=<size>-`, re-hashing the `.part`'s prefix because hash state
 * cannot be saved. Every request goes to the pinned URL, so an expired signed redirect is
 * resolved anew. A 200 where a 206 was due (Range ignored) starts over. Size and sha256 are
 * checked here, not trusted to If-Range (the Hugging Face CDN ignores a mismatching one); a
 * failed `.part` is ours and is deleted. The file is renamed into place, never over an existing
 * one, retrying on EBUSY / EPERM while a scanner holds it. Free space is checked before the first
 * byte; progress goes out once per percent or 500 ms; an abort stops within about two seconds and
 * keeps the `.part`.
 */
export const makeModelDownloader = (deps: ModelDownloaderDeps): ModelDownloader => ({
  download: async (request) => {
    const { signal } = request;
    const job = makeJob(deps, request);
    try {
      return await run(job);
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw signal?.aborted === true
        ? cancelled()
        : failure('INTERNAL', `Download of ${job.name} failed: ${messageOf(error)}`, {
            reason: 'io',
            cause: error,
            details: { code: codeOf(error) },
          });
    }
  },
});
