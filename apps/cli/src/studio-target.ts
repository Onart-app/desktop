import { DEFAULT_SERVER_PORT, resolvePathArg } from '@onart/contracts';

import { forbidden, invalidInput, isFailure } from './failure.ts';
import { recordedPort } from './studio-client.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';

/** The studio a command is pointed at by its options; unset parts fall back to the environment. */
export interface StudioTarget {
  /** `--port`: the studio listens on 127.0.0.1:<port>. */
  readonly port?: number;
  /** `--data-dir`, resolved to a Windows path: where its `run/studio.pid` lives. */
  readonly dataDir?: string;
}

/** The target options as typed on the command line. */
export interface TargetOptions {
  readonly port?: number;
  readonly dataDir?: string;
}

/** The launcher's command line for one `onart up` / `onart down`, with its target spelled out. */
export interface LauncherInvocation {
  readonly args: readonly string[];
}

/** Hosts a launcher can manage: it binds 127.0.0.1 only and kills only PIDs on this PC. */
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

/** `--data-dir` as a Windows path (every typed path goes through `resolvePathArg`). */
function resolveDataDir(
  io: CliEnvironment,
  typed: string | undefined,
): string | undefined | CliFailure {
  if (typed === undefined) return undefined;
  try {
    return resolvePathArg(typed, { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME }).win;
  } catch (error) {
    return invalidInput(`--data-dir: ${error instanceof Error ? error.message : String(error)}`, {
      path: typed,
    });
  }
}

/**
 * The studio `ONART_URL` names: undefined when unset or blank, a failure when it is not an
 * http(s) URL, else its URL (and port, when it has one).
 */
function genUrl(
  env: CliEnvironment['env'],
): undefined | CliFailure | { readonly url: URL; readonly port: number | undefined } {
  const raw = env.ONART_URL?.trim();
  if (raw === undefined || raw === '') return undefined;
  const url = URL.canParse(raw) ? new URL(raw) : undefined;
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
    return invalidInput('ONART_URL is not an http(s) URL', { ONART_URL: env.ONART_URL });
  }
  return { url, port: url.port === '' ? undefined : Number(url.port) };
}

/**
 * The target of `onart status`: `--port` and `--data-dir` as typed, checked against `ONART_URL`
 * (two different ports are an error, not a guess). `status` only reads, so the PID file is
 * not cross-checked: `ONART_URL` wins as it does for every other command.
 */
export function resolveStatusTarget(
  io: CliEnvironment,
  options: TargetOptions,
): StudioTarget | CliFailure {
  const dataDir = resolveDataDir(io, options.dataDir);
  if (isFailure(dataDir)) return dataDir;
  const named = genUrl(io.env);
  if (isFailure(named)) return named;
  const clash = portConflict(named?.port, options.port);
  if (clash !== undefined) return clash;
  return {
    ...(options.port !== undefined && { port: options.port }),
    ...(dataDir !== undefined && { dataDir }),
  };
}

/** `ONART_URL` and `--port` both name a port, and not the same one. */
function portConflict(
  urlPort: number | undefined,
  optionPort: number | undefined,
): CliFailure | undefined {
  if (urlPort === undefined || optionPort === undefined || urlPort === optionPort) {
    return undefined;
  }
  return invalidInput(
    `ONART_URL names port ${String(urlPort)} but --port says ${String(optionPort)}: ` +
      'they name two different studios. Unset ONART_URL or drop --port.',
    { ONART_URL_port: urlPort, port: optionPort },
  );
}

/** The studio `ONART_URL` and `--port` name, as the checks below see it. */
interface Named {
  readonly command: 'up' | 'down';
  readonly port: number;
  /** Which of the two named it, for the messages. */
  readonly source: 'ONART_URL' | '--port';
  readonly dataDir: string | undefined;
  /** True when `--data-dir` was typed. */
  readonly explicitDir: boolean;
}

/** `ONART_URL` must be a studio of this PC: a launcher binds 127.0.0.1 and kills only local PIDs. */
function checkLocal(
  env: CliEnvironment['env'],
  command: string,
  named: { readonly url: URL; readonly port: number | undefined },
): CliFailure | undefined {
  if (LOCAL_HOSTS.has(named.url.hostname) && named.port !== undefined) return undefined;
  return invalidInput(
    `onart ${command} manages a studio on this PC, but ONART_URL is ${named.url.href}: ` +
      'it needs host 127.0.0.1 or localhost and a port. Unset ONART_URL to act on the default studio.',
    { ONART_URL: env.ONART_URL },
  );
}

/** The PID file of the data dir is what `down` kills after a hang: it must be the named studio's. */
function checkRecord(named: Named, recorded: number | undefined): CliFailure | undefined {
  if (recorded === undefined || recorded === named.port) return undefined;
  const port = String(named.port);
  return invalidInput(
    `${named.source} names the studio on port ${port}, but ${named.dataDir ?? 'the data dir'}\\run\\studio.pid ` +
      `records the studio on port ${String(recorded)}. They are two different studios, so onart ${named.command} does nothing. ` +
      `Pass --data-dir of the studio on port ${port}, or unset ONART_URL to act on the recorded one.`,
    { port: named.port, recordedPort: recorded, dataDir: named.dataDir },
  );
}

/** `up` on another port with the default data dir would start a second server on its database. */
function checkSharedDir(named: Named, recorded: number | undefined): CliFailure | undefined {
  if (
    named.command !== 'up' ||
    named.explicitDir ||
    recorded !== undefined ||
    named.port === DEFAULT_SERVER_PORT
  ) {
    return undefined;
  }
  return invalidInput(
    `${named.source} names port ${String(named.port)}, which is not the default studio's (${String(DEFAULT_SERVER_PORT)}): ` +
      'onart up would start a second server on the default data dir. Pass --data-dir for a studio of its own.',
    { port: named.port, dataDir: named.dataDir },
  );
}

/** The failure (if any) of a launcher target that names `named.port`; reads the PID file once. */
async function checkNamedPort(named: Named): Promise<CliFailure | undefined> {
  const recorded = named.dataDir === undefined ? undefined : await recordedPort(named.dataDir);
  return checkRecord(named, recorded) ?? checkSharedDir(named, recorded);
}

/**
 * What `onart up` / `onart down` hand the launcher, so that it acts on exactly the studio the
 * target names and no other. The target is `ONART_URL` and/or `--port` (a port) and
 * `--data-dir` (else the environment's data dir, the user's `data/`). Refused, with nothing
 * run, when:

 * - `ONART_URL` is not a local studio (127.0.0.1 or localhost, with a port) (`checkLocal`);
 * - `ONART_URL` and `--port` name different ports;
 * - the data dir's `run/studio.pid` records another port than the one named (`checkRecord`);
 * - `up` names a port other than the default one, without `--data-dir` and with no PID file
 *   recording that port (`checkSharedDir`).

 * With no port named, the launcher takes the data dir's configured port, as before.
 */
export async function resolveLauncherTarget(
  io: CliEnvironment,
  command: 'up' | 'down',
  options: TargetOptions & { readonly open?: boolean; readonly force?: boolean },
): Promise<LauncherInvocation | CliFailure> {
  if (options.force === true) {
    return forbidden(
      "onart down --force stops the studio over work the user has open: that is the user's own quit from the app",
    );
  }
  const explicitDir = resolveDataDir(io, options.dataDir);
  if (isFailure(explicitDir)) return explicitDir;
  const port = launcherPort(io.env, command, options.port);
  if (isFailure(port)) return port;
  const dataDir = explicitDir ?? io.dataDir;
  if (port !== undefined) {
    const refusal = await checkNamedPort({
      command,
      port: port.value,
      source: port.source,
      dataDir,
      explicitDir: explicitDir !== undefined,
    });
    if (refusal !== undefined) return refusal;
  }
  return {
    args: [
      command,
      ...(options.open === true ? ['--open'] : []),
      ...(port === undefined ? [] : ['--port', String(port.value)]),
      ...(dataDir === undefined ? [] : ['--data-dir', dataDir]),
    ],
  };
}

/** The port `ONART_URL` and `--port` name together: undefined when neither, a failure when they clash. */
function launcherPort(
  env: CliEnvironment['env'],
  command: 'up' | 'down',
  optionPort: number | undefined,
): { readonly value: number; readonly source: Named['source'] } | CliFailure | undefined {
  const named = genUrl(env);
  if (isFailure(named)) return named;
  if (named !== undefined) {
    const refusal = checkLocal(env, command, named) ?? portConflict(named.port, optionPort);
    if (refusal !== undefined) return refusal;
  }
  const value = optionPort ?? named?.port;
  if (value === undefined) return undefined;
  return { value, source: named?.port === value ? 'ONART_URL' : '--port' };
}
