// Windows path text without Node: the one place that cuts a backslash path into its root and segments. `paths.ts` reads a typed
// path by it, and `data-folder.ts` joins and cuts the folders of an install by it (the shell and the CLI both run it, and
// contracts imports no Node builtin).

/** `segments` without `.` and empty ones, each `..` removing the one before it (none rises above the root). */
export const collapsed = (segments: readonly string[]): string[] => {
  const kept: string[] = [];
  for (const segment of segments) {
    if (segment === '..') {
      kept.pop();
    } else if (segment !== '.' && segment !== '') {
      kept.push(segment);
    }
  }
  return kept;
};

/** A backslash path split into its root (`E:\`, or `\\host\share\` for a UNC path) and the segments after it. */
export const splitRoot = (path: string): { root: string; segments: string[] } | undefined => {
  const drive = /^([A-Za-z]:\\)(.*)$/.exec(path);
  if (drive?.[1] !== undefined) {
    return { root: drive[1], segments: (drive[2] ?? '').split('\\') };
  }
  const parts = path.startsWith('\\\\') ? path.slice(2).split('\\') : [];
  return parts[0] === undefined || parts[1] === undefined
    ? undefined
    : { root: `\\\\${parts[0]}\\${parts[1]}\\`, segments: parts.slice(2) };
};

/** `root` and `segments` as one path, `.` and `..` resolved. */
export const placed = (root: string, segments: readonly string[]): string =>
  `${root}${collapsed(segments).join('\\')}`;

/** `base` and `names` as one path, the way `path.win32.join` writes it for an absolute base. */
export const windowsJoin = (base: string, ...names: readonly string[]): string =>
  `${base.replace(/[\\/]+$/, '')}\\${names.join('\\')}`;

/** The folder holding `path`; a root (`E:\`) is its own parent, and so is a text that is no absolute path. */
export const windowsDirname = (path: string): string => {
  const own = splitRoot(path.replaceAll('/', '\\'));
  return own === undefined ? path : placed(own.root, collapsed(own.segments).slice(0, -1));
};

/** The last name of `path`; empty for a root or a text that is no absolute path. */
export const windowsBasename = (path: string): string => {
  const own = splitRoot(path.replaceAll('/', '\\'));
  return own === undefined ? '' : (collapsed(own.segments).at(-1) ?? '');
};
