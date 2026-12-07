import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Every file below `directory` whose name `wanted` accepts, depth first, in name order within a folder. An unreadable
 * or missing folder is skipped; a link to a folder is not followed (a model root itself may be a link, and it is the
 * starting point, not a child). Read-only. `onFolder` hears every folder found below `directory`, parents first.
 */
export async function walkFiles(
  directory: string,
  wanted: (name: string) => boolean,
  onFolder?: (path: string) => void,
): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const found: string[] = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      onFolder?.(path);
      found.push(...(await walkFiles(path, wanted, onFolder)));
    } else if (wanted(entry.name)) {
      found.push(path);
    }
  }
  return found;
}
