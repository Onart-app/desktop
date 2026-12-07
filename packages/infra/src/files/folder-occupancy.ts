import { lstatSync, readdirSync } from 'node:fs';

/**
 * Whether a new project's folder may not be `folder`, since a workspace's own place may be a folder of the user's: a
 * file or a link stands there, or a folder that holds anything or cannot be read. Only a name with nothing on it is free, and
 * only a thing that really stands there counts, so the search for a free name always ends. Synchronous.
 */
export const isFolderOccupied = (folder: string): boolean => {
  let entry;
  try {
    entry = lstatSync(folder);
  } catch {
    // nothing stands there that can be seen (ENOENT, a drive that is gone): the name is free, and a refused write says the rest
    return false;
  }
  if (!entry.isDirectory()) {
    return true;
  }
  try {
    return readdirSync(folder).length > 0;
  } catch {
    // EPERM / EACCES: a folder that hides its content may hold anything of the user's
    return true;
  }
};
