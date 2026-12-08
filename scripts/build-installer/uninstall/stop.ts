/**
 * The stop that comes before any removal of an uninstall. The app's window comes first: the shell offers no quit to another
 * process, and a shell left running watches its studio, answers its stop with a page of its own and keeps the window open, so the
 * programs that run from the install folder but not from its `resources` folder (the shell and its renderers) are ended by their
 * path. This install's studio is then asked to go through its own launcher (the bundled `node.exe` and `launcher.mjs`, given this
 * install's data folder: `down --force`, `reap`, `status`), and whatever still runs from the install folder is ended by its path,
 * again and again until nothing is left, never by a name. Only `node:` and its own folder are imported, so the bundled Node runs it
 * straight from the install folder, the way `offer.ts` does.
 *
 *   node offer.ts stop --install <dir> [--log <file>]
 *
 * Exit codes: 0 nothing of this install runs any more, 1 something still does (the message on stderr, and with `--log` in that file).
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { placesOf } from './records.ts';

import type { Env } from './records.ts';

/** What a started program answered: its exit code and its standard output. */
export interface Ran {
  readonly code: number | null;
  readonly out: string;
}

/** Starts `file` with `args` and `env` added to the environment and waits at most `timeoutMs`; the test's fake stands in for it. */
export type Spawn = (
  file: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  timeoutMs: number,
) => Ran;

/** The longest one launcher command may take: `down` alone waits up to 45 s for the studio's own stop. */
const LAUNCHER_TIMEOUT_MS = 120_000;
/** The longest the end-by-path step may take, its own wait for the processes to go included. */
const END_TIMEOUT_MS = 60_000;
/** How many times the end-by-path step looks for what runs from the folder and ends it: a program started by one that ended goes at the next. */
const END_PASSES = 3;
/** The longest, in seconds, the step waits for the processes of one pass to exit. */
const EXIT_WAIT_S = 10;

/** The launcher commands, in the order they run: stop the studio, end what it left, ask whether it still runs. */
const LAUNCHER_COMMANDS = [['down', '--force'], ['reap'], ['status']] as const;

/** The install folder's bundled Node and launcher, where the app puts them. */
const launcherOf = (install: string): { node: string; main: string } => ({
  node: join(install, 'resources', 'node', 'node.exe'),
  main: join(install, 'resources', 'server', 'launcher.mjs'),
});

/** The command lines of the launcher steps for `install` with its data folder `dataDir`: every one names that data folder. */
const launcherLines = (install: string, dataDir: string): { file: string; args: string[] }[] => {
  const { node, main } = launcherOf(install);
  return LAUNCHER_COMMANDS.map((command) => ({
    file: node,
    args: [main, ...command, '--data-dir', dataDir],
  }));
};

/**
 * The PowerShell step that ends every process whose executable lies in the folder `ONART_PREFIX` names (it ends with a
 * backslash, so a folder with a longer name beside it is never matched), except the pids in `ONART_KEEP` and the processes that
 * lie in the folder `ONART_SPARE` names (none when it is empty). Each pass ends what one look found, waits for those processes
 * to exit (their own end, never a fixed pause) and looks again, up to {@link END_PASSES} passes, so a program started meanwhile by
 * one that was ending goes too. The last look is the answer: it prints the path of each one left, then how many. A look is one
 * `Get-CimInstance` query, which takes seconds on a loaded PC, so no verdict is read from the clock or from a second look.
 * The paths and the pids reach it through the environment, never through the script text.
 */
const END_BY_PATH = [
  "$prefix = $env:ONART_PREFIX; $spare = $env:ONART_SPARE; $keep = @($env:ONART_KEEP -split ',' | Where-Object { $_ } | ForEach-Object { [int]$_ })",
  'function Inside { @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) -and (-not $spare -or -not $_.ExecutablePath.StartsWith($spare, [StringComparison]::OrdinalIgnoreCase)) -and ($keep -notcontains [int]$_.ProcessId) }) }',
  `$left = @(Inside); for ($pass = 0; $pass -lt ${String(END_PASSES)} -and $left.Count -gt 0; $pass++) { $ids = @($left | ForEach-Object { [int]$_.ProcessId }); foreach ($id in $ids) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }; Wait-Process -Id $ids -Timeout ${String(EXIT_WAIT_S)} -ErrorAction SilentlyContinue; $left = @(Inside) }`,
  'foreach ($one in $left) { $one.ExecutablePath }',
  '$left.Count',
].join('; ');

/** The folder `install` as a prefix of the paths that lie in it: with its closing backslash. */
export const prefixOf = (install: string): string => `${install.replace(/[\\/]+$/, '')}\\`;

/** The system's PowerShell. */
const powershell = (): string =>
  join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );

/** The real {@link Spawn}: a program with no window, its output read whole. */
const spawnProgram: Spawn = (file, args, env, timeoutMs) => {
  const done = spawnSync(file, [...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
  });
  return { code: done.status, out: done.stdout };
};

/** What the stop found. */
export interface Stopped {
  /** Nothing of this install runs any more. */
  readonly stopped: boolean;
  /** What is left, in words for stderr. */
  readonly left: readonly string[];
}

/** Whether the launcher's `status` answer says the studio runs: its one JSON line has `state: "running"`. */
const reportsRunning = (answer: Ran): boolean => {
  try {
    const state = (JSON.parse(answer.out.trim().split(/\r?\n/).at(-1) ?? '') as { state?: unknown })
      .state;
    return state === 'running';
  } catch {
    return false; // no answer in words (the launcher did not start): the processes in the folder decide
  }
};

/** The most paths a reason names: a long list says nothing more. */
const NAMED_PROGRAMS = 5;

/**
 * Ends every program that runs from the install folder, `keep` and the folder `spare` (a path inside the install, or none)
 * excepted, and says what is left of them ("" when nothing), each left program by its path.
 */
const programsLeft = (
  install: string,
  keep: readonly number[],
  spawn: Spawn,
  spare?: string,
): string => {
  const ended = spawn(
    powershell(),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', END_BY_PATH],
    {
      ONART_PREFIX: prefixOf(install),
      ONART_KEEP: keep.join(','),
      ONART_SPARE: spare === undefined ? '' : prefixOf(spare),
    },
    END_TIMEOUT_MS,
  );
  const lines = ended.out.trim().split(/\r?\n/);
  const remaining = Number.parseInt(lines.at(-1) ?? '', 10);
  if (ended.code !== 0 || Number.isNaN(remaining)) {
    return `the programs of the install folder could not be listed (answer ${String(ended.code)})`;
  }
  const named = [...new Set(lines.slice(0, -1).filter((line) => line !== ''))]
    .slice(0, NAMED_PROGRAMS)
    .join(', ');
  return remaining > 0
    ? `${String(remaining)} programs still run from the install folder: ${named}`
    : '';
};

/**
 * Stops this install's studio: the programs of the install folder outside `resources` (the shell and its renderers) are ended by
 * their path, then the launcher's `down --force`, `reap` and `status` run with the install's data folder (when the bundled
 * launcher and a data folder are there), then every process still running from the install folder is ended by its path, `keep`
 * (this process and its parent, the uninstaller) excepted. It reports what is left.
 */
export const stopInstall = (
  install: string,
  env: Env,
  keep: readonly number[],
  spawn: Spawn = spawnProgram,
): Stopped => {
  const dataDir = placesOf(install, env)?.dataDir;
  const lines =
    dataDir !== undefined && existsSync(launcherOf(install).main)
      ? launcherLines(install, dataDir)
      : [];
  // the window first, so the shell can neither start the studio again nor keep a page up while the launcher stops it
  programsLeft(install, keep, spawn, join(install, 'resources'));
  const answers = lines.map(({ file, args }) => spawn(file, args, {}, LAUNCHER_TIMEOUT_MS));
  const left = [programsLeft(install, keep, spawn)];
  // the studio that answered before is asked again once what ran from the folder is gone: one that still answers is not ours to end
  const status = lines.at(-1);
  const answered = answers.at(-1);
  if (status !== undefined && answered !== undefined && reportsRunning(answered)) {
    const again = spawn(status.file, status.args, {}, LAUNCHER_TIMEOUT_MS);
    left.push(reportsRunning(again) ? 'the studio still answers' : '');
  }
  const words = left.filter((one) => one !== '');
  return { stopped: words.length === 0, left: words };
};
