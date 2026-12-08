import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { AppError, PRODUCT_NAME } from '@onart/contracts';

import type { ActFile, ActFiles, UpdateInstallers } from '@onart/core';
import type { UpdateAsset, UpdateFailure, UpdateRelease } from '@onart/contracts';

/** The most an installer may weigh: a release larger than this is not ours, and the disk is not filled with it. */
const MAX_INSTALLER_BYTES = 4 * 1024 ** 3;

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
 * What the file source (or a read) threw as the act's failure: the disk without room, a file whose hash is not the release's, any
 * other failure to fetch. An abort or a stopped row stays itself, and a failure that already names its reason keeps it.
 */
const failureOf = (error: unknown, signal: AbortSignal): unknown => {
  if (signal.aborted || (error instanceof AppError && error.code === 'CANCELLED')) {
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

/**
 * Refuses an installer whose name is not a plain file name or whose address is not one an installer may come from, and one the release
 * states no SHA-256 for.
 * @returns the SHA-256 the release states for it
 */
const checked = (asset: UpdateAsset): string => {
  if (!SAFE_NAME.test(asset.name) || !allowed(asset.url)) {
    throw failure(
      'download-failed',
      `The release names a file the studio will not fetch: ${asset.name}`,
    );
  }
  if (asset.sha256 === undefined) {
    throw failure('hash-missing', `The release states no checksum for ${asset.name}`);
  }
  return asset.sha256;
};

/** What {@link makeInstallerStore} is built from. */
export interface InstallerStoreOptions {
  /** The data folder's `updates` folder; made when it is not there. */
  readonly folder: string;
  /** The studio's download chain: both installers come through it, a row each in «Завантаження». */
  readonly files: ActFiles;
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

/** One asset of `release` as the file source takes it: a row of kind `update`, owned by its release. */
const assetFile = (
  release: UpdateRelease,
  asset: UpdateAsset,
  sha256: string,
  label: ActFile['label'],
): ActFile => ({
  kind: 'update',
  label,
  url: asset.url,
  sha256,
  bytes: asset.bytes,
  name: asset.name,
  owner: release.version,
  headers: HEADERS,
});

/** Whether `file` in `folder` is whole: its SHA-256 is `sha256`. */
const whole = async (
  folder: string,
  file: string,
  sha256: string,
  signal: AbortSignal,
): Promise<boolean> =>
  (await sha256Of(join(folder, file), signal).catch(() => undefined)) === sha256;

/**
 * The store of installers. `download` has the installer come through the studio's download chain (a row in «Завантаження», node:https,
 * size and SHA-256 checked against the SHA-256 the release states for it, free room checked before the first byte, named only when
 * whole); a whole copy that already is the release's own is not fetched again, and the release's hash text is never fetched. A release
 * that states no SHA-256 for its installer is `hash-missing`. A stopped or failed download leaves no `.part`. `verify` hashes the
 * installer again and removes one that differs. An address that is not `https` (or this PC's own) is refused.
 */
export const makeInstallerStore = (options: InstallerStoreOptions): InstallerStore => {
  const { folder } = options;
  return {
    download: async (release, report, signal, kept) => {
      const { installer } = release;
      const expected = checked(installer);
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
        if (await whole(folder, installer.name, expected, signal)) {
          report(installer.bytes, installer.bytes);
        } else {
          await rm(join(folder, installer.name), { force: true });
          const label: ActFile['label'] = kept
            ? { what: 'kept-installer', version: release.version }
            : { what: 'installer', version: release.version };
          await options.files.fetch({
            files: [assetFile(release, installer, expected, label)],
            folder,
            signal,
            discard: true,
            onProgress: (_index, { received, total }) => {
              report(received, total);
            },
          });
        }
      } catch (error) {
        throw failureOf(error, signal);
      }
      return installer.name;
    },
    verify: async (release, signal) => {
      const target = join(folder, release.installer.name);
      const expected = release.installer.sha256;
      if (expected === undefined) {
        await rm(target, { force: true });
        throw failure(
          'hash-missing',
          `The release states no checksum for ${release.installer.name}`,
        );
      }
      if ((await sha256Of(target, signal)) !== expected) {
        await rm(target, { force: true });
        throw failure(
          'hash-differs',
          `${release.installer.name} is not the file the release names`,
        );
      }
    },
    prune: (keep) => pruneInstallers(folder, keep),
  };
};

/**
 * Removes from the updates folder `folder` every installer, hash file and unfinished download but the installers named in `keep` (and
 * their hash files): see {@link InstallerStore.prune}.
 */
export const pruneInstallers = async (folder: string, keep: readonly string[]): Promise<void> => {
  const names = await readdir(folder).catch(() => [] as string[]);
  await Promise.all(
    names
      .filter((name) => {
        const base = OWNED.exec(name)?.[1];
        return base !== undefined && !keep.includes(base);
      })
      .map((name) => rm(join(folder, name), { force: true })),
  );
};
