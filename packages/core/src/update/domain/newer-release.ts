import { UPDATE_HASH_SUFFIX } from '@onart/contracts';

import { compareVersions, isPrerelease, parseVersion } from './version.ts';

import type { FeedRelease } from './release.ts';
import type { UpdateRelease } from '@onart/contracts';

const INSTALLER_SUFFIX = '.exe';

/**
 * The release as something that can be installed, else undefined: it carries both files, the installer (`.exe`) and
 * `<installer>.sha256` beside it. A release missing either is no install, so a half-published one is never offered or kept.
 */
export const releaseOf = (release: FeedRelease): UpdateRelease | undefined => {
  const installer = release.assets.find((asset) => asset.name.endsWith(INSTALLER_SUFFIX));
  if (installer === undefined) {
    return undefined;
  }
  const hash = release.assets.find((asset) => asset.name === installer.name + UPDATE_HASH_SUFFIX);
  if (hash === undefined) {
    return undefined;
  }
  return {
    version: release.tag.trim().replace(/^v/, ''),
    notes: release.notes,
    publishedAt: release.publishedAt,
    installer: {
      name: installer.name,
      url: installer.url,
      bytes: installer.bytes,
      ...(installer.sha256 === undefined ? {} : { sha256: installer.sha256 }),
    },
    hash: { name: hash.name, url: hash.url, bytes: hash.bytes },
  };
};

/**
 * The release as an update when it counts, else undefined. It counts when its version is newer than the running one by semver, it is
 * a pre-release only if the running version is one, and it is installable ({@link releaseOf}).
 */
export const newerRelease = (running: string, release: FeedRelease): UpdateRelease | undefined => {
  const now = parseVersion(running);
  const next = parseVersion(release.tag);
  if (now === undefined || next === undefined) {
    return undefined;
  }
  if (compareVersions(next, now) <= 0 || (release.prerelease && !isPrerelease(now))) {
    return undefined;
  }
  return releaseOf(release);
};
