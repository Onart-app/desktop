import { normalizePath, sameFolder } from '@onart/contracts';

/** The folder above a Windows path (`E:\data\projects\sandbox` → `E:\data\projects`); null at a drive root. */
export function parentFolder(windowsPath: string): string | null {
  const trimmed = windowsPath.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'));
  return cut > 0 ? trimmed.slice(0, cut) : null;
}

/** A folder without the separators at its end (`E:\MyStudio\engines\comfy\` → `…\comfy`); a drive root keeps its one. */
export function tidyPath(path: string): string {
  const cut = path.replace(/[\\/]+$/, '');
  return /^[A-Za-z]:$/.test(cut) ? `${cut}\\` : cut;
}

/** A folder in the one spelling folders are compared by: backslashes, no trailing separator, lower case (the contracts' owner). */
export const comparablePath = normalizePath;

/** Whether two folders are the same one (Windows: case-insensitive, separators and a trailing one ignored; the contracts' owner). */
export const samePath = sameFolder;

/**
 * A path cut in the middle for a narrow line: the drive and the last two folders stay (`E:\…\data-1\projects`), so the
 * folder's name is never the part that is lost; when those still pass `max` characters the last folder stays alone
 * (`E:\…\projects`), whole, so a line that cuts its end later still shows the name. A path shorter than `max`, or a
 * folder right on the drive, is returned whole.
 */
export function shortPath(path: string, max = 28): string {
  const parts = tidyPath(path).split(/[\\/]+/);
  if (path.length <= max || parts.length <= 2) {
    return path;
  }
  const drive = parts[0] ?? '';
  const lastTwo = `${drive}\\…\\${parts.slice(-2).join('\\')}`;
  return lastTwo.length <= max ? lastTwo : `${drive}\\…\\${parts.at(-1) ?? ''}`;
}
