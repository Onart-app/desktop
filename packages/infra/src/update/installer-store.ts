import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { AppError, PRODUCT_NAME } from '@onart/contracts';

import { makeDiskProbe } from '../disk/disk-probe.ts';
import { writeAtomic } from '../files/atomic-file.ts';
import { makeModelDownloader } from '../models/model-downloader.ts';
import { nodeFetch } from '../models/node-fetch.ts';

import type { ModelDownloaderDeps } from '../models/model-downloader.ts';
import type { UpdateInstallers } from '@onart/core';
import type { UpdateAsset, UpdateFailure } from '@onart/contracts';

/** The most an installer may weigh: a release larger than this is not ours, and the disk is not filled with it. */
const MAX_INSTALLER_BYTES = 4 * 1024 ** 3;

/** The most a hash file may weigh: one line. */
const MAX_HASH_BYTES = 4096;

/** A file name the updates folder may hold: letters, digits, dot, dash, underscore; never a path. */
const SAFE_NAME = /^[A-Za-z0-9._-]{1,120}$/;

/** What the updates folder holds that this module owns: an installer, its hash file, a download in progress. */
const OWNED = /^(.+\.exe)(?:\.sha256)?(?:\.part)?$/;

/**
 * What a request to a release asset carries: `Accept: application/octet-stream` asks GitHub's asset address for the bytes (the
 * default answer is the asset's JSON), and the API wants a `User-Agent`. Nothing names this PC or carries a credential.
 */
const HEADERS: Readonly<Record<string, string>> = {
  accept: 'application/octet-stream',
  'user-agent': PRODUCT_NAME,
};

/** The SHA-256 of a hash file's text: its first 64 hex digits (`<hex>` or `<hex>  <name>`, as `sha256sum` writes), lower-cased. */
const hashOfText = (text: string): string | undefined =>
  /^\s*([0-9a-fA-F]{64})(?![0-9a-fA-F])/.exec(text)?.[1]?.toLowerCase();

/** An `AppError` that carries the act's failure reason. */
const failure = (reason: UpdateFailure, message: string, cause?: unknown): AppError =>
  new AppError('INTERNAL', message, {
    details: { reason },
    ...(cause === undefined ? {} : { cause }),
  });

/** Whether the downloader refused a file whose bytes were the pinned size but not the pinned SHA-256 (not one that came short or long). */
const differs = (details: Record<string, unknown> | undefined): boolean =>
  details?.actualSha256 !== undefined &&
  details.expectedSha256 !== undefined &&
  details.actualSha256 !== details.expectedSha256 &&
  details.actualBytes === details.expectedBytes;

/**
 * What the downloader (or a read) threw as the act's failure: the disk without room, a file whose hash is not the release's, any
 * other failure to fetch. An abort stays itself, and a failure that already names its reason keeps it.
 */
const failureOf = (error: unknown, signal: AbortSignal): unknown => {
  if (signal.aborted) {
    return error;
  }
  if (!(error instanceof AppError)) {
    return failure('download-failed', 'The installer could not be fetched', error);
  }
  const reason = error.details?.reason;
  if (reason === 'low-disk') {
    return failure('no-room', error.message, error);
  }
  if (reason === 'integrity' && differs(error.details)) {
    return failure('hash-differs', error.message, error);
  }
  return reason === 'hash-missing' || reason === 'download-failed'
    ? error
    : failure('download-failed', error.message, error);
};

/** Whether `url` is an address an installer may come from: `https`, or `http` on this PC alone (a test's fake of the release API). */
const allowed = (url: string): boolean => {
  try {
    const { protocol, hostname } = new URL(url);
    return (
      protocol === 'https:' ||
      (protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(hostname))
    );
  } catch {
    return false;
  }
};

/** Refuses an asset whose name is not a plain file name or whose address is not one an installer may come from. */
const checked = (asset: UpdateAsset): void => {
  if (!SAFE_NAME.test(asset.name) || !allowed(asset.url)) {
    throw failure(
      'download-failed',
      `The release names a file the studio will not fetch: ${asset.name}`,
    );
  }
};

/** What {@link makeInstallerStore} is built from. */
export interface InstallerStoreOptions {
  /** The data folder's `updates` folder; made when it is not there. */
  readonly folder: string;
  /** The downloader's retry limits and pauses; its own defaults unless a test shortens them. */
  readonly tuning?: Pick<ModelDownloaderDeps, 'maxAttempts' | 'retryBaseMs' | 'sleep'> | undefined;
}

/** The installers of releases in the updates folder: fetched, checked, and tidied by their owner. */
export interface InstallerStore extends UpdateInstallers {
  /**
   * Removes every installer, hash file and unfinished download but the installers named in `keep` (and their hash files). Called
   * only once the new version has started cleanly, so the previous installer is there for the way back until then.
   */
  prune(keep: readonly string[]): Promise<void>;
}

/** The SHA-256 of a file, read through. */
const sha256Of = async (file: string, signal: AbortSignal): Promise<string> => {
  const digest = createHash('sha256');
  await pipeline(createReadStream(file), digest, { signal });
  return digest.digest('hex');
};

/** The text of the release's hash file, checked to hold a SHA-256. */
const fetchHash = async (hash: UpdateAsset, signal: AbortSignal): Promise<string> => {
  const response = await nodeFetch(hash.url, { headers: HEADERS, redirect: 'follow', signal });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw failure('download-failed', `${hash.name} answered ${String(response.status)}`);
  }
  const text = (await response.text()).slice(0, MAX_HASH_BYTES);
  if (hashOfText(text) === undefined) {
    throw failure('hash-missing', `${hash.name} holds no SHA-256`);
  }
  return text;
};

/**
 * The store of installers. `download` fetches the release's hash file, then the installer through the models' downloader (node:https,
 * a `.part` that resumes, size and SHA-256 checked against the hash file, free room checked before the first byte, named only when
 * whole), and keeps the hash file beside it; a whole copy that already is the release's own is not fetched again. `verify` hashes the
 * installer again against that file and removes one that differs. An address that is not `https` (or this PC's own) is refused.
 * Nothing is left half-made but a `.part` that a next try resumes.
 */
export const makeInstallerStore = (options: InstallerStoreOptions): InstallerStore => {
  const { folder } = options;
  const downloader = makeModelDownloader({
    disk: makeDiskProbe(),
    headers: HEADERS,
    ...options.tuning,
  });
  return {
    download: async (release, report, signal) => {
      const { installer, hash } = release;
      checked(installer);
      checked(hash);
      if (installer.bytes > MAX_INSTALLER_BYTES) {
        throw failure('download-failed', `${installer.name} is larger than an installer may be`);
      }
      try {
        await mkdir(folder, { recursive: true });
        // a cut download of another installer is of no use: only this one's part resumes
        await Promise.all(
          (await readdir(folder))
            .filter((name) => name.endsWith('.part') && name !== `${installer.name}.part`)
            .map((name) => rm(join(folder, name), { force: true })),
        );
        const text = await fetchHash(hash, signal);
        const target = join(folder, installer.name);
        const whole = await sha256Of(target, signal).catch(() => undefined);
        if (whole === hashOfText(text)) {
          report(installer.bytes, installer.bytes);
        } else {
          await rm(target, { force: true });
          await downloader.download({
            source: {
              url: installer.url,
              folder: '',
              bytes: installer.bytes,
              sha256: hashOfText(text),
              file: installer.name,
            },
            root: folder,
            signal,
            onProgress: ({ received, total }) => {
              report(received, total);
            },
          });
        }
        await writeAtomic(join(folder, hash.name), text);
      } catch (error) {
        throw failureOf(error, signal);
      }
      return installer.name;
    },
    verify: async (release, signal) => {
      const target = join(folder, release.installer.name);
      const hashFile = await readFile(join(folder, release.hash.name), 'utf8').catch(() => '');
      const expected = hashOfText(hashFile);
      if (expected === undefined) {
        await rm(target, { force: true });
        throw failure('hash-missing', `${release.hash.name} holds no SHA-256`);
      }
      if ((await sha256Of(target, signal)) !== expected) {
        await rm(target, { force: true });
        throw failure(
          'hash-differs',
          `${release.installer.name} is not the file the release names`,
        );
      }
    },
    prune: async (keep) => {
      const names = await readdir(folder).catch(() => [] as string[]);
      await Promise.all(
        names
          .filter((name) => {
            const base = OWNED.exec(name)?.[1];
            return base !== undefined && !keep.includes(base);
          })
          .map((name) => rm(join(folder, name), { force: true })),
      );
    },
  };
};
