import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { writeAtomic } from '@onart/infra';

/** What a launcher runs: the Node that runs the CLI, the CLI's entry, and the compile cache the CLI starts faster with. */
export interface LauncherTarget {
  readonly nodeExe: string;
  readonly cliMain: string;
  readonly compileCache?: string | undefined;
}

/** The launchers' file names and texts: `onart.cmd` for cmd and PowerShell, `onart` (a shell script) for Git Bash and WSL. */
export type LauncherFiles = Readonly<Record<'onart.cmd' | 'onart', string>>;

/** A path with `/` for the separator: both Git Bash and a Windows program read it, and no `\` needs escaping in a shell. */
const slashed = (path: string): string => path.replaceAll('\\', '/');

/** `text` as one shell word in single quotes. */
const shellWord = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;

/** `text` as a batch-file word: a `%` is doubled, the whole in quotes. */
const batchWord = (text: string): string => `"${text.replaceAll('%', '%%')}"`;

/** The batch launcher: CRLF lines; a path outside ASCII needs the UTF-8 code page, or cmd reads it as OEM text. */
const cmdText = ({ nodeExe, cliMain, compileCache }: LauncherTarget): string => {
  const lines = [
    '@echo off',
    'rem Written by Onart; it is rewritten when the install moves.',
    // a batch file's `set` outlives it in the caller's cmd session; the exit code still survives the implicit endlocal
    'setlocal',
    ...(compileCache === undefined
      ? []
      : [`set "NODE_COMPILE_CACHE=${compileCache.replaceAll('%', '%%')}"`]),
    `${batchWord(nodeExe)} ${batchWord(cliMain)} %*`,
  ];
  const text = `${lines.join('\r\n')}\r\n`;
  // eslint-disable-next-line no-control-regex -- the test is "anything outside ASCII"
  return /[^\u0000-\u007f]/.test(text) ? `@chcp 65001 >nul\r\n${text}` : text;
};

/**
 * The shell launcher for Git Bash and WSL. In WSL it turns the Windows `node.exe` path into a Linux one and hands the variables
 * the CLI reads through `WSLENV` (the distribution's name makes it read a path as WSL's), exactly as the repo's own script does.
 */
const shellText = ({ nodeExe, cliMain, compileCache }: LauncherTarget): string =>
  [
    '#!/bin/sh',
    '# Written by Onart; it is rewritten when the install moves.',
    `node=${shellWord(slashed(nodeExe))}`,
    `main=${shellWord(slashed(cliMain))}`,
    ...(compileCache === undefined
      ? []
      : [`export NODE_COMPILE_CACHE=${shellWord(slashed(compileCache))}`]),
    // A Windows program started from WSL inherits the name through `WSLENV` and has no `wslpath`: it runs the Windows path as it is.
    'if [ -n "${WSL_DISTRO_NAME:-}" ] && command -v wslpath >/dev/null 2>&1; then',
    '  node="$(wslpath -u "$node")"',
    '  export WSLENV="WSL_DISTRO_NAME:ONART_URL:CLAUDE_PROJECT_DIR/p:NODE_COMPILE_CACHE${WSLENV:+:$WSLENV}"',
    'fi',
    'exec "$node" "$main" "$@"',
    '',
  ].join('\n');

/** Both launchers for `target`. */
export const commandLaunchers = (target: LauncherTarget): LauncherFiles => ({
  'onart.cmd': cmdText(target),
  onart: shellText(target),
});

/**
 * Writes the launchers into `dir`, each only when the file is missing or differs, so a start that finds them in place touches
 * nothing (a running `onart` is never overwritten for nothing).
 */
export const writeLaunchers = async (dir: string, files: LauncherFiles): Promise<void> => {
  for (const [name, text] of Object.entries(files)) {
    const file = join(dir, name);
    const current = await readFile(file, 'utf8').catch(() => undefined);
    if (current !== text) {
      await writeAtomic(file, text);
    }
  }
};

/**
 * What `onart.exe` reads from `onart.target` beside it (apps/cli/launcher/Onart.cs): the node, the CLI's entry and the compile
 * cache, a line each. The exe is one program for every install; this file is where an install's paths live, rewritten like the others.
 */
const launcherTargetText = ({ nodeExe, cliMain, compileCache }: LauncherTarget): string =>
  `${nodeExe}\n${cliMain}\n${compileCache ?? ''}\n`;

/** The codes a copy over a running program fails with on Windows. */
const BUSY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

/**
 * Puts `onart.exe` (`source`: the built launcher the repo carries) and its `onart.target` into `dir` beside the other launchers,
 * each only when it differs. The exe beats `onart.cmd` in the PATH search, and unlike the `.cmd` it never lets cmd.exe read the
 * arguments. An exe a running `onart` holds cannot be replaced: that copy is left for the next start.
 */
export const writeLauncherExe = async (
  dir: string,
  source: string,
  target: LauncherTarget,
): Promise<void> => {
  const targetFile = join(dir, 'onart.target');
  const text = launcherTargetText(target);
  if ((await readFile(targetFile, 'utf8').catch(() => undefined)) !== text) {
    await writeAtomic(targetFile, text);
  }
  const wanted = await readFile(source);
  const file = join(dir, 'onart.exe');
  const current = await readFile(file).catch(() => undefined);
  if (current?.equals(wanted) === true) {
    return;
  }
  try {
    await writeFile(file, wanted);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (current === undefined || code === undefined || !BUSY_CODES.has(code)) {
      throw error;
    }
  }
};
