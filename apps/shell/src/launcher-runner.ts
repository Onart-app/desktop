import { spawn } from 'node:child_process';

import type { LauncherRun, LauncherRunnerPort } from './ports.ts';

/** Where the launcher runs from: the bundled Node 26 on the bundled launcher (never Electron's Node). */
export interface LauncherRunnerOptions {
  /** `node.exe` of the bundle (Node 26). */
  readonly nodeExe: string;
  /** The launcher's entry, `launcher.mjs` of the bundle (dev: `apps/server/src/launcher/main.ts`). */
  readonly launcherMain: string;
  /** The working directory of the launcher (the data dir). */
  readonly cwd: string;
}

/** After the launcher exits, how long its pipes may take to drain. */
const DRAIN_MS = 1000;
/** Most of stdout and stderr that is kept: the launcher prints one small object and one line. */
const MAX_OUTPUT_CHARS = 64 * 1024;

/**
 * Runs `node <launcher> <command> <args>` as a hidden child, collects its
 * output and waits for it. The launcher detaches the server itself, so the server outlives
 * this child and the shell. The run ends on the launcher's exit, not on pipe close. When
 * `timeoutMs` passes the runner ends the one child it started (by its own handle, never by name)
 * and answers `timedOut`; a server the launcher already started keeps running and is found by
 * the next `up`.
 */
export const nodeLauncherRunner = (options: LauncherRunnerOptions): LauncherRunnerPort => ({
  run: (command, args, timeoutMs) =>
    new Promise<LauncherRun>((resolve) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let settled = false;
      const finish = (exitCode: number | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(limit);
        resolve({ exitCode, stdout, stderr, timedOut });
      };

      const child = spawn(options.nodeExe, [options.launcherMain, command, ...args], {
        cwd: options.cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      const limit = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, timeoutMs);

      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        stdout = (stdout + chunk).slice(-MAX_OUTPUT_CHARS);
      });
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        stderr = (stderr + chunk).slice(-MAX_OUTPUT_CHARS);
      });
      child.once('error', (error) => {
        stderr = error.message;
        finish(null);
      });
      child.once('exit', (exitCode) => {
        const drained = (): boolean => child.stdout.readableEnded && child.stderr.readableEnded;
        if (drained()) {
          finish(exitCode);
          return;
        }
        // Wait for what is buffered, but never for a pipe a grandchild may hold open.
        const giveUp = setTimeout(() => {
          finish(exitCode);
        }, DRAIN_MS);
        const check = (): void => {
          if (!drained()) return;
          clearTimeout(giveUp);
          finish(exitCode);
        };
        child.stdout.once('end', check);
        child.stderr.once('end', check);
      });
    }),
});
