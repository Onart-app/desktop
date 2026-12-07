import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { mainTreeOf } from '../../apps/server/src/main-tree.ts';

import { dropGitEnv } from './clean-env.ts';

/*
 * What the studio's command-line tools share: the main tree, a process run, and the one-line answer. Every command prints one short JSON line, so the
 * session that called it keeps its context small.
 */

/** The result of a finished process. */
export interface Ran {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Options of {@link run}. */
export interface RunOptions {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly input?: string;
}

/**
 * Runs a program to the end without a shell; a program that cannot start has status 127 and its message in `stderr`. No
 * `GIT_*` of this process is passed on; `options.env` may still set one on purpose.
 */
export const run = (program: string, args: readonly string[], options: RunOptions = {}): Ran => {
  const result = spawnSync(program, args, {
    cwd: options.cwd,
    env: { ...dropGitEnv({ ...process.env }), ...options.env },
    input: options.input,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) return { status: 127, stdout: '', stderr: result.error.message };
  return { status: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
};

/** Runs git in `cwd`. */
export const git = (cwd: string, args: readonly string[]): Ran => run('git', args, { cwd });

/** The repo this file belongs to: the main tree, or a linked worktree of it. */
const SCRIPT_TREE = resolve(import.meta.dirname, '..', '..');

/** The main tree of the repo the running script belongs to. */
export const MAIN_TREE = mainTreeOf(SCRIPT_TREE);

/** Prints the command's one JSON line. */
export const emit = (value: unknown): void => {
  process.stdout.write(`${JSON.stringify(value)}\n`);
};

/** Whether the command line asks for the usage (`--help` or `-h`, anywhere): it is answered before anything is read. */
export const wantsHelp = (argv: readonly string[]): boolean =>
  argv.some((arg) => arg === '--help' || arg === '-h');

/** The one-line failure every command ends with: exit 1, `{ ok: false, error }`. */
export const fail = (message: string, extra: Record<string, unknown> = {}): number => {
  emit({ ok: false, error: message, ...extra });
  return 1;
};
