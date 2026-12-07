import { joinWindows } from './frame-name.ts';
import { isProvenBelow } from './trash-path.ts';
import { REFS_FOLDER as REFS } from '../../projects/index.ts';

const clean = (path: string): string => path.replaceAll('/', '\\').replace(/\\+$/, '');

/** The parent of a Windows path. */
const parentOf = (path: string): string => clean(path).replace(/\\[^\\]*$/, '');

const depthOf = (path: string): number => clean(path).split('\\').length;

/**
 * The folders a project's deletion may remove once its files are gone, deepest first (then by name), each once (letter case
 * ignored): `<root>\.onart\refs` with `<root>\.onart`, and every folder that held a removed file, with all its ancestors up
 * to the root (the root itself is not listed: see {@link rootIsNamedBy}). Pure: the caller
 * removes each with a non-recursive «only if empty», so a folder that still holds anything stays.
 * @param root the project's output root
 * @param removed the paths of the files removed, or removed earlier (frames purged before the deletion): only their
 * folders matter, so a path not proven below `root` (`isProvenBelow`: one that climbs out by `..` too) is ignored
 */
export const foldersToTry = (root: string, removed: readonly string[]): string[] => {
  const found = new Map<string, string>();
  const add = (folder: string): void => {
    let current = clean(folder);
    while (isProvenBelow(root, current)) {
      found.set(current.toLowerCase(), current);
      current = parentOf(current);
    }
  };
  add(joinWindows(root, REFS));
  for (const path of removed) {
    if (isProvenBelow(root, path)) {
      add(parentOf(path));
    }
  }
  return [...found.entries()]
    .sort(([a], [b]) => depthOf(b) - depthOf(a) || a.localeCompare(b))
    .map(([, folder]) => folder);
};

/**
 * True when the root folder is the one the studio made for the project: its last segment equals the slug (letter
 * case ignored). Any other root may be the user's own folder, which a deletion never removes.
 */
export const rootIsNamedBy = (root: string, slug: string): boolean =>
  clean(root).split('\\').at(-1)?.toLowerCase() === slug.toLowerCase();

/**
 * True when `folder` is, or holds, the output root of one of `others`: such a folder is never removed, even empty.
 */
export const holdsAnyRoot = (folder: string, others: readonly string[]): boolean =>
  others.some((other) => {
    const root = clean(other).toLowerCase();
    const mine = clean(folder).toLowerCase();
    return root === mine || root.startsWith(`${mine}\\`);
  });
