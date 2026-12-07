import { AppError, sameFolder } from '@onart/contracts';

import type { Opened } from '@onart/contracts';

/** What {@link makeOpenKnownFolder} is built from. */
export interface OpenKnownFolderDeps {
  /** The folders the studio itself names now: the gallery, models and engine folders, the data folder, every project's root, every workspace's place. */
  known: () => readonly string[];
  /** Shows a folder in the system's file manager (the real Explorer, or a recorder in a test); it refuses a folder that does not exist. */
  open: (path: string) => Promise<void>;
}

/**
 * Opens a folder in the file manager, but only one the studio names itself (`known`): a request never takes a path of the PC at its word, so a
 * foreign path is `NOT_FOUND` and nothing opens. The comparison is the studio's own (case, slashes and a closing separator do not matter).
 */
export function makeOpenKnownFolder(deps: OpenKnownFolderDeps): (path: string) => Promise<Opened> {
  return (path) =>
    Promise.try(async () => {
      if (!deps.known().some((folder) => sameFolder(folder, path))) {
        throw new AppError('NOT_FOUND', `${path} is not a folder the studio keeps`, {
          details: { path },
        });
      }
      await deps.open(path);
      return { opened: true };
    });
}
