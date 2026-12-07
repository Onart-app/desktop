import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

import { makeLineSplitter } from './uv-progress.ts';

import type { CommandResult, CommandSpec, RunCommand } from './types.ts';

/** Options of {@link makeCommandRunner}. */
export interface CommandRunnerOptions {
  /** Stops a process and its descendants (default: `taskkill /T /F` on that one PID). */
  readonly killTree?: (pid: number) => Promise<void>;
  /** How much of each output stream the result keeps, from the end (default 64 KiB). */
  readonly tailChars?: number;
  /** How long to wait for a killed child to close its pipes before giving up (default 10 s). */
  readonly killWaitMs?: number;
}

const TAIL_CHARS = 64 * 1024;
const KILL_WAIT_MS = 10_000;

/** `taskkill` by full path: ends one PID and the children it started. */
const taskkillTree = (pid: number): Promise<void> =>
  new Promise((resolve) => {
    const exe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    const killer = spawn(exe, ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
      shell: false,
    });
    killer.once('error', () => {
      resolve();
    });
    killer.once('close', () => {
      resolve();
    });
  });

const cancelled = (spec: CommandSpec): AppError =>
  new AppError('CANCELLED', `${spec.command} was cancelled`);

/**
 * The real command runner: `spawn` with no shell, a hidden window, stdin closed, the given
 * environment only. Output reaches `onLine` line by line and the result keeps the tails.
 * On abort it stops the one child it started, and that child's descendants, by PID — never by
 * name, never anything else — and rejects with `CANCELLED` once the child is closed.
 */
export const makeCommandRunner = (options: CommandRunnerOptions = {}): RunCommand => {
  const killTree = options.killTree ?? taskkillTree;
  const tailChars = options.tailChars ?? TAIL_CHARS;
  const killWaitMs = options.killWaitMs ?? KILL_WAIT_MS;
  return (spec) =>
    new Promise<CommandResult>((resolve, reject) => {
      if (spec.signal?.aborted === true) {
        reject(cancelled(spec));
        return;
      }
      const child = spawn(spec.command, [...spec.args], {
        cwd: spec.cwd,
        env: { ...spec.env },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
      });
      const tails = { stdout: '', stderr: '' };
      let aborted = false;
      let giveUp: NodeJS.Timeout | undefined;
      const onAbort = (): void => {
        // The listener goes at `exit`, but an abort may land in the same tick: never end a pid
        // whose process has ended (Windows hands a freed pid to a stranger within a second).
        if (child.exitCode !== null || child.signalCode !== null) return;
        aborted = true;
        if (child.pid !== undefined) void killTree(child.pid);
        giveUp = setTimeout(() => {
          reject(cancelled(spec));
        }, killWaitMs);
      };
      const stopListening = (): void => {
        spec.signal?.removeEventListener('abort', onAbort);
      };
      const finish = (): void => {
        stopListening();
        if (giveUp !== undefined) clearTimeout(giveUp);
      };
      const splitters = (['stdout', 'stderr'] as const).map((stream) => {
        const splitter = makeLineSplitter((line) => spec.onLine?.(stream, line));
        child[stream].setEncoding('utf8');
        child[stream].on('data', (chunk: string) => {
          tails[stream] = (tails[stream] + chunk).slice(-tailChars);
          splitter.push(chunk);
        });
        return splitter;
      });
      spec.signal?.addEventListener('abort', onAbort, { once: true });
      child.once('error', (error) => {
        finish();
        reject(
          new AppError('ENGINE_FAILED', `${spec.command} did not start: ${error.message}`, {
            details: { kind: 'other', command: spec.command },
            cause: error,
          }),
        );
      });
      // `close` can come long after `exit` (a grandchild may hold the pipes): the pid is dead at `exit`.
      child.once('exit', stopListening);
      child.once('close', (code) => {
        finish();
        for (const splitter of splitters) splitter.flush();
        if (aborted) reject(cancelled(spec));
        else resolve({ code: code ?? -1, stdout: tails.stdout, stderr: tails.stderr });
      });
    });
};
