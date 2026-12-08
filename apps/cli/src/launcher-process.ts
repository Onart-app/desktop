import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { IN_REPO } from './install-place.ts';

/**
 * The launcher's entry as a file path only: the CLI starts it as a separate process and never imports server code. From the repo
 * it is `apps/server/src/launcher/main.ts`; installed, the bundle's `launcher.mjs` beside `cli.mjs`.
 */
const LAUNCHER_MAIN = fileURLToPath(
  new URL(IN_REPO ? '../../server/src/launcher/main.ts' : './launcher.mjs', import.meta.url),
);

/** The script the user's app shortcut runs through `Onart.exe` (`scripts/shell-dev.ts`): it starts the app window detached and prints one JSON line. */
const SHELL_MAIN = fileURLToPath(new URL('../../../scripts/shell-dev.ts', import.meta.url));

/** The app's own start, the exe of the user's shortcut (`scripts/app-launcher/Onart.exe`, built by `scripts/build-launcher.ts`); absent on a PC where it was not built. */
const APP_EXE = fileURLToPath(new URL('../../../scripts/app-launcher/Onart.exe', import.meta.url));

/** How one launcher run ended: its exit code and what it printed. */
export interface LauncherRun {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs the launcher with `args` (`up [--open]`, `down`) and collects its output. */
export type RunLauncher = (args: readonly string[]) => Promise<LauncherRun>;

/** After the launcher exits, how long its pipes may take to drain. */
const DRAIN_MS = 1000;

/**
 * Starts a program (this very node.exe, `process.execPath`, the pinned Node 26, on a script; or the app's exe) as a child process, hidden, and waits for it.
 * What it starts detaches itself, so it outlives both this CLI and the WSL shell that started it. The run
 * ends on the child's exit, not on pipe close: a grandchild holding an inherited pipe handle cannot keep `onart` waiting.
 */
const runProgram =
  (
    program: () => { readonly command: string; readonly before: readonly string[] },
    env?: NodeJS.ProcessEnv,
  ): RunLauncher =>
  (args) =>
    new Promise((resolve, reject) => {
      const { command, before } = program();
      const child = spawn(command, [...before, ...args], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        ...(env === undefined ? {} : { env: { ...process.env, ...env } }),
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
      child.once('error', reject);
      child.once('exit', (exitCode) => {
        const finish = (): void => {
          clearTimeout(timer);
          resolve({ exitCode, stdout, stderr });
        };
        const timer = setTimeout(finish, DRAIN_MS);
        child.stdout.once('end', () => {
          if (child.stderr.readableEnded) finish();
          else child.stderr.once('end', finish);
        });
      });
    });

/** Runs the studio's launcher (`up`, `down`). */
export const runLauncher: RunLauncher = runProgram(() => ({
  command: process.execPath,
  before: [LAUNCHER_MAIN],
}));

/**
 * Starts the app window as the user's shortcut does (`--data-dir <dir> --agent-port <n>`) through `Onart.exe`, the one start of the
 * app (no box on a failure: the answer is read here); a window already open comes to the front. Without the exe it runs the same
 * script on this Node.
 */
export const runShell: RunLauncher = runProgram(
  () =>
    existsSync(APP_EXE)
      ? { command: APP_EXE, before: [] }
      : { command: process.execPath, before: [SHELL_MAIN] },
  { ONART_LAUNCHER_QUIET: '1' },
);
