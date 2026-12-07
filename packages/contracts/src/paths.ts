import { z } from 'zod';

const DRIVE_PATH = /^([A-Za-z]):\\(.*)$/;
const WSL_UNC = /^\\\\(?:wsl\.localhost|wsl\$)\\([^\\]+)(?:\\(.*))?$/i;
const MNT_PATH = /^\/mnt\/([a-z])(?:\/(.*))?$/;
/** A Git Bash drive path (`/e/…`): read only where no WSL distro is known (Windows mode). */
const GIT_BASH_PATH = /^\/([A-Za-z])(?:\/(.*))?$/;
/** Characters Windows forbids in a file name (the drive colon is not in the tail). */
const ILLEGAL_NAME_CHARS = /[<>:"|?*]/;

/**
 * A Windows absolute path: a drive path (`E:\…`) or the UNC path of a WSL distro. A `.` or
 * `..` segment is rejected (no traversal), and so is any of `<>:"|?*` in a drive path's tail.
 */
export const WindowsAbsolutePathSchema = z
  .string()
  .refine((value) => parseWindows(value) !== undefined, {
    message: 'Expected a Windows absolute path: E:\\… or \\\\wsl.localhost\\<distro>\\…',
  })
  // Shown as `format: "path"` in the input's JSON Schema: `onart api` translates a string there from any path form.
  .meta({ format: 'path' });

/** A path in both forms; every path the API returns is one. */
export const PathPairSchema = z.object({
  win: WindowsAbsolutePathSchema,
  wsl: z.string().startsWith('/'),
});
/** A path in both forms: Windows (canonical) and WSL. */
export type PathPair = z.infer<typeof PathPairSchema>;

/**
 * Builds the `{ win, wsl }` pair from a Windows absolute path: `E:\a b` ↔ `/mnt/e/a b`, and
 * `\\wsl.localhost\<distro>\home\x` (or `\\wsl$\…`) ↔ `/home/x`. Forward slashes are
 * accepted; repeated and trailing separators are dropped (a drive root keeps `E:\`).
 * @throws {RangeError} for anything else (a relative path, `E:` alone, a network share, a `.` /
 *   `..` segment, a character Windows forbids in a drive path's tail):
 *   such paths have no WSL form; config and API inputs reject them first via
 *   `WindowsAbsolutePathSchema`.
 */
export function pathPairFromWindows(win: string): PathPair {
  const parsed = parseWindows(win);
  if (parsed === undefined) {
    throw new RangeError(`Not a Windows absolute path: ${win}`);
  }
  return parsed;
}

/**
 * Builds the `{ win, wsl }` pair from an absolute WSL path: `/mnt/<d>/…` ↔ `<D>:\…`; any other
 * path ↔ `\\wsl.localhost\<distro>\…`, so `distro` is the caller's `WSL_DISTRO_NAME`.
 * @throws {RangeError} for a relative path, a `.` / `..` segment, a character Windows forbids
 *   in a `/mnt/<d>/…` tail, or (for the UNC form) an empty distro or one holding a separator.
 */
export function pathPairFromWsl(wsl: string, distro: string): PathPair {
  if (!wsl.startsWith('/')) {
    throw new RangeError(`Not an absolute WSL path: ${wsl}`);
  }
  const rest = joinParts(wsl.split('/'), '/');
  const drive = MNT_PATH.exec(`/${rest}`);
  let win: string;
  if (drive?.[1] === undefined) {
    if (!/^[^\\/]+$/.test(distro)) {
      throw new RangeError(`Not a WSL distro name: "${distro}"`);
    }
    win = `\\\\wsl.localhost\\${distro}\\${rest.replaceAll('/', '\\')}`;
  } else {
    win = `${drive[1].toUpperCase()}:\\${(drive[2] ?? '').replaceAll('/', '\\')}`;
  }
  const parsed = parseWindows(win);
  if (parsed === undefined) {
    throw new RangeError(`Not a valid path: ${wsl}`);
  }
  return parsed;
}

/** Where a typed path argument is read from: the process's cwd and the caller's WSL distro. */
export interface PathContext {
  /**
   * The Windows cwd of node.exe. From WSL, interop translates the shell's cwd: `/mnt/e/x`
   * arrives as `E:\x`, a Linux-FS cwd as `\\wsl.localhost\<distro>\…`.
   */
  readonly cwd: string;
  /** `WSL_DISTRO_NAME` (passed by the CLI launchers through `WSLENV`); unset on plain Windows. */
  readonly distro: string | undefined;
}

/** `segments` without `.` and empty ones, each `..` removing the one before it (none rises above the root). */
const collapsed = (segments: readonly string[]): string[] => {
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
const splitRoot = (path: string): { root: string; segments: string[] } | undefined => {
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
const placed = (root: string, segments: readonly string[]): string =>
  `${root}${collapsed(segments).join('\\')}`;

/** The absolute Windows form of a typed (non-WSL) path: relative to `cwd` unless it has a root of its own. */
const windowsPathOf = (input: string, cwd: string): string => {
  const typed = input.replaceAll('/', '\\');
  const own = splitRoot(typed);
  if (own !== undefined) {
    return placed(own.root, own.segments);
  }
  const home = splitRoot(cwd.replaceAll('/', '\\'));
  if (typed.startsWith('\\\\') || home === undefined) {
    return typed; // a network share, or a cwd that is no path: `pathPairFromWindows` refuses it
  }
  if (typed.startsWith('\\')) {
    return placed(home.root, typed.split('\\'));
  }
  const drive = /^([A-Za-z]):(.*)$/.exec(typed); // `E:x`: relative to the cwd of that drive
  if (drive?.[1] !== undefined) {
    const rest = (drive[2] ?? '').split('\\');
    return home.root.toLowerCase().startsWith(`${drive[1].toLowerCase()}:`)
      ? placed(home.root, [...home.segments, ...rest])
      : placed(`${drive[1]}:\\`, rest);
  }
  return placed(home.root, [...home.segments, ...typed.split('\\')]);
};

/**
 * Reads a typed path argument in any form the caller may type, and returns both forms:
 * an absolute WSL path (`/mnt/e/…`, `/home/…`), a Git Bash drive path (`/e/…`, when no distro
 * is known), a Windows absolute path (`E:\…`, `\\wsl.localhost\…`) or a path relative to the cwd. `.` and `..` are resolved first.
 * Only typed path options go through here — the CLI launchers never rewrite argv.
 * @throws {RangeError} when the path has no Windows and WSL form (a network share, a
 *   Linux path with no distro known, a character Windows forbids).
 */
export function resolvePathArg(input: string, context: PathContext): PathPair {
  if (input === '') {
    throw new RangeError('Empty path');
  }
  if (input.startsWith('/') && !input.startsWith('//')) {
    const wsl = `/${collapsed(input.split('/')).join('/')}`;
    const distro = context.distro ?? '';
    if (!MNT_PATH.test(wsl) && distro === '') {
      const gitBash = GIT_BASH_PATH.exec(wsl);
      if (gitBash?.[1] !== undefined) {
        return pathPairFromWindows(
          `${gitBash[1].toUpperCase()}:\\${(gitBash[2] ?? '').replaceAll('/', '\\')}`,
        );
      }
      throw new RangeError(
        `${input} is a Linux path, but WSL_DISTRO_NAME is unset (run it from a WSL shell, or give a drive path: /e/…, E:\\…)`,
      );
    }
    return pathPairFromWsl(wsl, distro);
  }
  return pathPairFromWindows(windowsPathOf(input, context.cwd));
}

function parseWindows(input: string): { win: string; wsl: string } | undefined {
  const value = input.replaceAll('/', '\\');
  const drive = DRIVE_PATH.exec(value);
  if (drive?.[1] !== undefined) {
    const letter = drive[1];
    const parts = (drive[2] ?? '').split('\\').filter((part) => part !== '');
    if (parts.some((part) => part === '.' || part === '..' || ILLEGAL_NAME_CHARS.test(part))) {
      return undefined;
    }
    const tail = parts.join('\\');
    return {
      win: `${letter.toUpperCase()}:\\${tail}`,
      wsl:
        tail === ''
          ? `/mnt/${letter.toLowerCase()}`
          : `/mnt/${letter.toLowerCase()}/${toWsl(tail)}`,
    };
  }
  const unc = WSL_UNC.exec(value);
  if (unc?.[1] !== undefined) {
    const parts = (unc[2] ?? '').split('\\').filter((part) => part !== '');
    if (parts.some((part) => part === '.' || part === '..')) {
      return undefined;
    }
    const tail = parts.join('\\');
    return {
      win: tail === '' ? `\\\\wsl.localhost\\${unc[1]}` : `\\\\wsl.localhost\\${unc[1]}\\${tail}`,
      wsl: `/${toWsl(tail)}`,
    };
  }
  return undefined;
}

function joinParts(parts: string[], separator: string): string {
  return parts.filter((part) => part !== '').join(separator);
}

function toWsl(tail: string): string {
  return tail.replaceAll('\\', '/');
}
