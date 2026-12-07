import { normalizePath, sameFolder } from './process-identity.ts';

/** `path` without the separators at its end. */
const bare = (path: string): string => path.replace(/[\\/]+$/, '');

/** The folder a path lies in; undefined for a drive's top and for a whole drive (a drive is never a root). */
const parentOf = (path: string): string | undefined => {
  const text = bare(path);
  const cut = Math.max(text.lastIndexOf('\\'), text.lastIndexOf('/'));
  const parent = cut <= 0 ? undefined : text.slice(0, cut);
  return parent === undefined || /^[A-Za-z]:$/.test(parent) ? undefined : parent;
};

/**
 * The Onart folder: the one folder that holds both the models and the engines, as the studio keeps them (the engines' root, or
 * ComfyUI's home itself when it stands alone, beside the models folder). Undefined when they stand in different folders, or in the
 * top of a drive.
 */
export const rootOfFolders = (models: string, engine: string): string | undefined => {
  const parent = parentOf(models);
  const other = parentOf(engine);
  return parent !== undefined && other !== undefined && sameFolder(parent, other)
    ? parent
    : undefined;
};

/**
 * Where `folder`, which lies in `base`, stands when `base` is `to`: the same path below it (`D:\Studio` → `F:\Studio` takes
 * `D:\Studio\models` to `F:\Studio\models`). Undefined when `folder` does not lie in `base`.
 */
export const placeInRoot = (base: string, folder: string, to: string): string | undefined => {
  const inside = normalizePath(folder).startsWith(`${normalizePath(base)}\\`);
  return inside ? `${bare(to)}\\${bare(folder).slice(bare(base).length + 1)}` : undefined;
};
