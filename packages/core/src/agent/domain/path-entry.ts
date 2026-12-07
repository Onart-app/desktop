// The user's PATH as text: `;`-separated entries, possibly with `%VARS%` still unexpanded. Pure: the registry
// is the infra adapter's; these two functions decide what the stored text becomes.

/** The longest user PATH the studio writes: the system's own editor stops here, and a longer value can lose entries on some programs. */
export const USER_PATH_MAX = 2047;

/** An entry as compared: unquoted, trimmed, no trailing separator, case folded (Windows paths are case-insensitive). */
const keyOf = (entry: string): string =>
  entry
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/[\\/]+$/, '')
    .toLowerCase();

/** Whether `entry` is one of the entries of `path`. */
export const hasEntry = (path: string, entry: string): boolean => {
  const wanted = keyOf(entry);
  return path.split(';').some((one) => keyOf(one) === wanted);
};

/**
 * `path` with `entry` first, so the `onart` the studio that registers it owns is the one the shell finds first: unless it already
 * is the first entry (then `path` itself, byte for byte), an entry of it elsewhere moves to the front. The rest keeps its order
 * and is otherwise untouched, `%VARS%` included; no `;` is doubled.
 */
export const withEntryFirst = (path: string, entry: string): string => {
  if (keyOf(path.split(';')[0] ?? '') === keyOf(entry)) {
    return path;
  }
  const rest = withoutEntry(path, entry).replace(/^;+/, '');
  return rest.trim() === '' ? entry : `${entry};${rest}`;
};

/** `path` without the entries equal to `entry`; the order and every other entry stay as they were (`path` itself when none matched). */
export const withoutEntry = (path: string, entry: string): string => {
  if (!hasEntry(path, entry)) {
    return path;
  }
  const wanted = keyOf(entry);
  return path
    .split(';')
    .filter((one) => keyOf(one) !== wanted)
    .join(';');
};
