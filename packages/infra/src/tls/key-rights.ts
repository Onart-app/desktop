import { execFile } from 'node:child_process';
import { chmod, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Windows' own tools by their full path: a shell's PATH may put another `whoami` first (Git Bash's is not Windows'), and nothing on it may stand in for `icacls`. */
const system32 = (tool: string): string =>
  join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'System32', tool);

/** How long Windows' own tools may take for one file. */
const TOOL_MS = 15_000;

/**
 * Who may read and write a private key's file. Set when the file is written (before its content goes in) and checked each time the
 * studio starts to use it; a key that others can read is never used.
 */
export interface KeyRights {
  /** Makes `file` readable and writable by the user who runs the studio alone. */
  restrict(file: string): Promise<void>;
  /** Whether only that user has any right on `file`. */
  isRestricted(file: string): Promise<boolean>;
}

/** The user who runs the studio as Windows names them and by their SID (`DOMAIN\name`, `S-1-5-…`). */
const windowsUser = async (): Promise<{ name: string; sid: string }> => {
  const { stdout } = await run(system32('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], {
    windowsHide: true,
    timeout: TOOL_MS,
  });
  const [name = '', sid = ''] = [...stdout.matchAll(/"([^"]*)"/g)].map((match) => match[1] ?? '');
  if (name === '' || !/^S-1-\d+(?:-\d+)+$/.test(sid)) {
    throw new Error('Windows did not name the user who runs the studio');
  }
  return { name, sid };
};

/**
 * The principals of the rights `icacls` lists for `file`, one per entry: the first line starts with the file's path, every entry
 * reads `<principal>:(<rights>)`.
 */
const principalsOf = (listing: string, file: string): string[] =>
  listing
    .split(/\r?\n/)
    .map((line) => line.trim())
    .map((line) => (line.startsWith(file) ? line.slice(file.length).trim() : line))
    .filter((line) => line.includes(':('))
    .map((line) => line.slice(0, line.indexOf(':(')));

/** How `icacls /remove` names a principal it listed: an account it could not resolve is listed by its bare SID. */
const removable = (principal: string): string =>
  /^S-1-\d+(?:-\d+)+$/.test(principal) ? `*${principal}` : principal;

/**
 * Windows: `icacls` drops the inherited rights and grants the running user alone, by SID, so a renamed account still holds; a
 * right given to anyone else on the file itself (which `/inheritance:r` keeps) is removed after.
 */
export const windowsKeyRights: KeyRights = {
  restrict: async (file) => {
    const { name, sid } = await windowsUser();
    await run(system32('icacls.exe'), [file, '/inheritance:r', '/grant:r', `*${sid}:F`], {
      windowsHide: true,
      timeout: TOOL_MS,
    });
    const { stdout } = await run(system32('icacls.exe'), [file], {
      windowsHide: true,
      timeout: TOOL_MS,
    });
    for (const principal of principalsOf(stdout, file)) {
      if (principal.toLowerCase() !== name.toLowerCase()) {
        await run(system32('icacls.exe'), [file, '/remove', removable(principal)], {
          windowsHide: true,
          timeout: TOOL_MS,
        });
      }
    }
  },
  isRestricted: async (file) => {
    const [{ name }, { stdout }] = await Promise.all([
      windowsUser(),
      run(system32('icacls.exe'), [file], { windowsHide: true, timeout: TOOL_MS }),
    ]);
    const principals = principalsOf(stdout, file);
    return principals.length === 1 && principals[0]?.toLowerCase() === name.toLowerCase();
  },
};

/** Anywhere else: the owner reads and writes, nobody else. */
const posixKeyRights: KeyRights = {
  restrict: (file) => chmod(file, 0o600),
  isRestricted: async (file) => ((await stat(file)).mode & 0o077) === 0,
};

/** The rights of the platform the studio runs on. */
export const systemKeyRights: KeyRights =
  process.platform === 'win32' ? windowsKeyRights : posixKeyRights;
