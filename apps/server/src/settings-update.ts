/**
 * The `update` section of `config.json`: the repository the app's releases are read from (absent is the product's own). The releases
 * are public and read with no key. Pure: the settings store (`settings.ts`) calls it under its one write path.
 */
import { UPDATE_DEFAULT_REPO } from '@onart/contracts';

import type { UpdateFile, UpdateSettings, UpdateSettingsPatch } from '@onart/contracts';

/** What the section reads from a config: its raw `update` section. */
export interface UpdateView {
  update?: UpdateFile | undefined;
}

/** The repository the releases are read from now. */
export const updateRepoOf = (view: UpdateView): string => view.update?.repo ?? UPDATE_DEFAULT_REPO;

/** The section as `settings.get` shows it: the repository in force. */
export const updateSettingsOf = (view: UpdateView): UpdateSettings => ({
  repo: updateRepoOf(view),
});

/**
 * What an older build stored in the section and this one never reads: its key (`token`). A write that does not name the section carries
 * the section on without it; the result is the `update` entry to merge over the file's content (`{}` when there is nothing to drop).
 */
export const updateWithoutOldKey = (stored: unknown): { update?: unknown } => {
  if (typeof stored !== 'object' || stored === null || !('token' in stored)) {
    return {};
  }
  const rest = Object.fromEntries(Object.entries(stored).filter(([key]) => key !== 'token'));
  return { update: Object.keys(rest).length === 0 ? undefined : rest };
};

/**
 * The `update` section of `config.json` after a change: a repository the patch does not name stays, `''` forgets it, and one equal to
 * the default is not stored (departures only); `undefined` when nothing is left, so the section goes.
 */
export const updateFile = (
  stored: unknown,
  patch: UpdateSettingsPatch,
): Record<string, string> | undefined => {
  const kept = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >;
  const repo = patch.repo ?? kept.repo;
  return typeof repo === 'string' && repo !== '' && repo !== UPDATE_DEFAULT_REPO
    ? { repo }
    : undefined;
};
