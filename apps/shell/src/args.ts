/**
 * The shell's command line: `--data-dir <dir>` (dev runs, tests and agents; an installed app gets its
 * data folder from the pointer file when it is absent, see `data-folder.ts`) and
 * `--port <n>` (optional: without it the studio's port is the one in `<data-dir>/config.json`,
 * see `configured-port.ts`; with it the studio is pinned to loopback). The dev shell also takes the
 * agent flags (`--agent-port`, `--instance` and its companions; `instance-args.ts`) and `--hmr`. Electron adds
 * its own switches and, in a run from a bundle, the script path; both are ignored.
 */
import { isAbsolute, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { checkDataDir as checkDataFolder } from '@onart/contracts/light';

import { AGENT_OPTIONS, readAgentArgs, shown } from './instance-args.ts';

import type { FlagValues, InstanceArgs } from './instance-args.ts';

/** The arguments the shell runs with. */
export interface ShellArgs {
  /** Absolute data dir (not on C: unless this is an installed app); undefined when `--data-dir` is absent (an installed app then reads its pointer). */
  readonly dataDir: string | undefined;
  /** `--port` as given; undefined when the flag is absent (the config's port is used then). */
  readonly port: number | undefined;
  /** `--agent-port`: the agent API's port (9260 = the user's window, 9261-9269 = an instance); undefined without the flag. */
  readonly agentPort: number | undefined;
  /** `--instance` and its companions: an attach-only app instance with no tray and an off-screen window; undefined for the user's shell. */
  readonly instance: InstanceArgs | undefined;
  /** `--hmr`: load the SPA from the Vite dev server (9242) so edits show at once; dev shell only (`hmr.ts`); undefined without the flag. */
  readonly hmr: true | undefined;
}

/** Parsed arguments, or the reason they are refused. */
export type ShellArgsResult = ShellArgs | { readonly error: string };

/** What the data folder rules need to know of the running build: an installed app keeps no guard on the system drive. */
export interface BuildKind {
  readonly packaged: boolean;
}

/**
 * A folder for the app's data as the shell accepts it from `--data-dir` (`label` names where it came from): the shared rules
 * (`checkDataDir` of the contract, which the pointer file is held to as well), on the path as this process resolves it, so a
 * rooted `\data` is taken on the current drive.
 */
export const checkDataDir = (
  dir: unknown,
  label = '--data-dir',
  build: BuildKind = { packaged: false },
): string | { readonly error: string } =>
  checkDataFolder(typeof dir === 'string' && isAbsolute(dir) ? resolve(dir) : dir, label, build);

/** `raw` as a whole number, or 0 when it is not made of digits only. */
const wholeNumber = (raw: unknown): number =>
  typeof raw === 'string' && /^\d{1,5}$/.test(raw) ? Number(raw) : 0;

/** The port from `--port` (absent: undefined), or why it is refused. */
const readPort = (raw: unknown): number | undefined | { readonly error: string } => {
  if (raw === undefined) return undefined;
  const port = wholeNumber(raw);
  return port >= 1 && port <= 65_535
    ? port
    : { error: `--port must be a whole number from 1 to 65535, got ${shown(raw)}` };
};

/** The flags after `--data-dir`: the port and the agent flags. */
const readRest = (
  values: FlagValues,
  dataDir: string | undefined,
  repo: string | undefined,
): ShellArgsResult => {
  const port = readPort(values.port);
  if (typeof port === 'object') return port;
  const agent = readAgentArgs(values, { dataDir, port: values.port }, repo);
  return 'error' in agent
    ? agent
    : { dataDir, port, hmr: values.hmr === true ? true : undefined, ...agent };
};

/**
 * Reads `argv` (the arguments after the executable). `repo` is the repo root of the dev shell: an
 * instance may not use `<repo>/data` (the user's data); other runs pass none. `build` says whether this is an installed app.
 */
export const parseShellArgs = (
  argv: readonly string[],
  repo?: string,
  build: BuildKind = { packaged: false },
): ShellArgsResult => {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      'data-dir': { type: 'string' },
      port: { type: 'string' },
      hmr: { type: 'boolean' },
      ...AGENT_OPTIONS,
    },
    strict: false,
    allowPositionals: true,
  });
  const given = values['data-dir'];
  const dataDir = given === undefined ? undefined : checkDataDir(given, '--data-dir', build);
  if (typeof dataDir === 'object') return dataDir;
  return readRest(values, dataDir, repo);
};
