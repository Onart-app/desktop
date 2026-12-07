import { isWindowsDeviceName, SLUG_MAX } from './ids.ts';
import { PROJECT_NAME_MAX, sameName } from './project.ts';

import type { Workspace } from './workspace.ts';

/** Ukrainian letters to Latin (the national 2010 table, simplified); anything else becomes a hyphen. */
const LATIN: Readonly<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'h',
  ґ: 'g',
  д: 'd',
  е: 'e',
  є: 'ie',
  ж: 'zh',
  з: 'z',
  и: 'y',
  і: 'i',
  ї: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ь: '',
  ю: 'iu',
  я: 'ia',
};

/** The slug of a name with no letters or digits in it. */
const FALLBACK_SLUG = 'project';

/**
 * The first free name of a new thing the user did not name: `base`, else `base 2`, `base 3`…; with `numbered` always a number,
 * from 1 (`base 1`, `base 2`…: a new workspace is «Простір N»). Names are compared the way the studio compares them
 * (`sameName`: any letter case, «Банер» and «банер» are one), so a name that differs only by case counts as taken.
 */
export function freeName(
  taken: Iterable<string>,
  base: string,
  { numbered = false }: { numbered?: boolean } = {},
): string {
  const used = [...taken];
  const isFree = (name: string) => !used.some((other) => sameName(other, name));
  if (!numbered && isFree(base)) {
    return base;
  }
  for (let n = numbered ? 1 : 2; ; n += 1) {
    const suffix = ` ${String(n)}`;
    // the base is clipped, never the number: a name stays within the limit and still tells the numbers apart
    const name = `${base.slice(0, PROJECT_NAME_MAX - suffix.length).trimEnd()}${suffix}`;
    if (isFree(name)) {
      return name;
    }
  }
}

/** The slug of a workspace name with no letters or digits in it (`workspaceFolder`). */
const FALLBACK_FOLDER = 'workspace';

/**
 * A name as a slug (`Банер-хвилі` → `baner-khvyli`): lowercase Latin words joined by single hyphens, at most `SLUG_MAX`
 * characters, `fallback` (`project`) when nothing is left. It is a folder name, so a Windows device name (`con`) becomes
 * `con-<fallback>`.
 */
export function slugify(name: string, fallback: string = FALLBACK_SLUG): string {
  const latin = name.toLowerCase().replaceAll(/[а-щьюяіїєґ]/g, (char) => LATIN[char] ?? char);
  const slug = latin
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '');
  if (isWindowsDeviceName(slug)) {
    return `${slug}-${fallback}`;
  }
  return slug === '' ? fallback : slug;
}

/** `base`, or `base-2`, `base-3` … — the first one `isTaken` lets through, still within the slug limit. */
function firstFree(base: string, isTaken: (candidate: string) => boolean): string {
  if (!isTaken(base)) {
    return base;
  }
  for (let n = 2; ; n += 1) {
    const suffix = `-${String(n)}`;
    const candidate = `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!isTaken(candidate)) {
      return candidate;
    }
  }
}

/** `base`, or `base-2`, `base-3` … — the first one not in `taken`, still within the slug limit. */
export const uniqueSlug = (base: string, taken: ReadonlySet<string>): string =>
  firstFree(base, (candidate) => taken.has(candidate));

/**
 * The folder a new workspace gets inside the gallery: its name as a slug (`workspace` when nothing is left), else the
 * first free `-2`, `-3` … among `taken` (the other workspaces' folders and the folders of the projects in the gallery, compared
 * as given: pass them lowercase). A slug is never `_trash`, `.onart` (no underscore, no dot) nor a Windows device name.
 */
export const workspaceFolder = (name: string, taken: ReadonlySet<string>): string =>
  uniqueSlug(slugify(name, FALLBACK_FOLDER), taken);

/** `folder` without a trailing separator. */
const trimmed = (folder: string): string => folder.replace(/[\\/]+$/, '');

/**
 * Where a workspace's new projects are made: the folder the user set (`storageRoot`), else `<gallery>\<folder>`, else
 * the gallery itself (a normal workspace the start step has not given a folder yet); `null` for the anonymous session, which
 * has no place. The one reader of the answer: core, `onart` and the SPA all call it.
 */
export function workspacePlace(
  workspace: Pick<Workspace, 'kind' | 'folder' | 'storageRoot'>,
  gallery: string,
): string | null {
  if (workspace.kind === 'anonymous') {
    return null;
  }
  if (workspace.storageRoot !== null) {
    return workspace.storageRoot.win;
  }
  return workspace.folder === null ? trimmed(gallery) : `${trimmed(gallery)}\\${workspace.folder}`;
}

/**
 * The folder of a new project in `place` (a workspace's place): `<place>\<slug>`, else the first free `<slug>-2`,
 * `<slug>-3` … that `isTaken` lets through (the slug stays; a project's folder may differ from it).
 */
export const newProjectRoot = (
  place: string,
  slug: string,
  isTaken: (root: string) => boolean = () => false,
): string => {
  const base = trimmed(place);
  return `${base}\\${firstFree(slug, (candidate) => isTaken(`${base}\\${candidate}`))}`;
};
