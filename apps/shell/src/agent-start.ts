/**
 * Starts the agent API for a shell window, through {@link AgentHostPort}. The shell
 * calls it only with an `agent` config, which `main.ts` builds only on the dev shell (two locks, see
 * `agent-gate.ts`); a shell without the host port starts nothing. It also settles the token: an
 * instance is handed one by its broker, the user's window always makes its own (whatever its
 * environment held) and leaves it in `<data>/shell/agent/token` for the CLI to read. The user's window
 * also makes its own owner token (`owner-token` beside it, for `onart --owner` on `reload` and `quit`);
 * an instance needs none, its owner routes act like `act`.
 */
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

import { AGENT_ARGUMENT } from './bridge.ts';
import { AGENT_PORT_BASE } from './instance-args.ts';
import { optional } from './optional.ts';

import type { InstanceArgs } from './instance-args.ts';
import type { ShellLog } from './shell-log.ts';
import type {
  AgentHostHandle,
  AgentHostInput,
  AgentHostPort,
  DataFolderFilesPort,
  ShellWindow,
} from './ports.ts';

/** The agent API's settings the shell is started with. */
export interface AgentConfig {
  /** The port to listen on: 9260 + slot. */
  readonly port: number;
  /** The token from the broker (from the environment); only an instance uses it, the user's window always makes its own. */
  readonly token?: string;
}

/**
 * The `agent` entry of the shell's config for `--agent-port` and the token taken from the environment:
 * `{}` without the flag. Spread it into the config.
 */
export const agentConfigOf = (
  port: number | undefined,
  secrets: { readonly token?: string | undefined } | undefined,
): { readonly agent?: AgentConfig } => {
  if (port === undefined) return {};
  return { agent: { port, ...optional('token', secrets?.token) } };
};

/**
 * The window's `additionalArguments` when the shell runs the API in it: the preload's flag
 * ({@link AGENT_ARGUMENT}). Nothing without a host and a config (a release shell, or no `--agent-port`).
 */
export const agentArguments = (
  host: AgentHostPort | undefined,
  agent: AgentConfig | undefined,
): { readonly additionalArguments?: readonly string[] } =>
  host !== undefined && agent !== undefined ? { additionalArguments: [AGENT_ARGUMENT] } : {};

/** The folder of the API's own files below the data dir (inside what Electron may write, `<data>/shell`). */
const agentFolder = (dataDir: string): string => join(dataDir, 'shell', 'agent');

/** The user's token file, read by the CLI. */
export const tokenFile = (dataDir: string): string => join(agentFolder(dataDir), 'token');

/** The user's owner token file, read by `onart --owner` (reload and quit on the user's window). */
export const ownerTokenFile = (dataDir: string): string =>
  join(agentFolder(dataDir), 'owner-token');

/** The file that says why an instance stopped before it was ready (the broker reads it). */
export const problemFile = (dataDir: string): string => join(agentFolder(dataDir), 'problem.txt');

/** Why an instance without a token does not start. */
const NO_TOKEN = 'an instance needs the token its broker hands it through the environment';

/** What starting the API came to. */
export type AgentStart =
  | { readonly kind: 'off' }
  | { readonly kind: 'on'; readonly handle: AgentHostHandle }
  | { readonly kind: 'failed'; readonly message: string };

/** What the start needs. */
export interface AgentStartInput {
  readonly host: AgentHostPort | undefined;
  readonly files: DataFolderFilesPort;
  /** The API's settings; absent: the shell was not asked for the API and nothing starts. */
  readonly agent: AgentConfig | undefined;
  /** Set for an app instance (slot 1-9); absent for the user's window (slot 0). */
  readonly instance: InstanceArgs | undefined;
  readonly dataDir: string;
  readonly build: string;
  readonly window: ShellWindow;
  readonly studioUrl: () => string;
  /** Whether the studio may hold an anonymous session (see `AgentHostInput.sessionLives`). */
  readonly sessionLives: () => Promise<boolean>;
  /** The orderly quit of the shell. */
  readonly quit: () => void;
  /** The size to emulate (see `planWindow`). */
  readonly emulate?: { readonly width: number; readonly height: number } | undefined;
  /** The shell's own log, handed to the API for its refusals and errors. */
  readonly log?: ShellLog | undefined;
}

/** Records why the shell stopped early, for whoever started it (best effort). */
export const writeProblem = async (
  files: DataFolderFilesPort,
  dataDir: string,
  text: string,
): Promise<void> => {
  try {
    await files.makeFolder(agentFolder(dataDir));
    await files.writeAtomic(problemFile(dataDir), `${text}\n`);
  } catch {
    // The exit code still says it failed.
  }
};

/** The secrets of one window: its token, and the owner token (the user's window only). */
interface Tokens {
  readonly token: string;
  readonly ownerToken?: string;
}

/** A new random secret: 32 bytes as hex. */
const newSecret = (): string => randomBytes(32).toString('hex');

/** The user's tokens: new random ones, each in its file beside the other. */
const makeLeadTokens = async (files: DataFolderFilesPort, dataDir: string): Promise<Tokens> => {
  const tokens = { token: newSecret(), ownerToken: newSecret() };
  await files.makeFolder(agentFolder(dataDir));
  await files.writeAtomic(tokenFile(dataDir), tokens.token);
  await files.writeAtomic(ownerTokenFile(dataDir), tokens.ownerToken);
  return tokens;
};

/**
 * The tokens for this window: an instance uses the one its broker handed in (none: it does not start) and
 * has no owner token; the user's window makes its own, never one from the environment, so the files are
 * always the ones the API accepts.
 */
const settleTokens = async (
  input: AgentStartInput,
  agent: AgentConfig,
): Promise<Tokens | undefined> => {
  if (input.instance === undefined) return makeLeadTokens(input.files, input.dataDir);
  return agent.token === undefined ? undefined : { token: agent.token };
};

/** The text of a thrown value. */
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** What the host is started with: the shell's facts, the settled tokens and the window. */
const hostInputOf = (
  input: AgentStartInput,
  agent: AgentConfig,
  tokens: Tokens,
): AgentHostInput => {
  const slot = agent.port - AGENT_PORT_BASE;
  return {
    window: input.window,
    port: agent.port,
    tier: slot === 0 ? 'lead' : 'agent',
    name: input.instance?.name ?? 'lead',
    slot,
    dataDir: input.dataDir,
    build: input.build,
    studioUrl: input.studioUrl,
    sessionLives: input.sessionLives,
    token: tokens.token,
    quit: input.quit,
    ...optional('ownerToken', tokens.ownerToken),
    ...optional('emulate', input.emulate),
    ...optional('log', input.log),
  };
};

/** Settles the token and starts the host; a host that refuses rejects. */
const launch = async (
  host: AgentHostPort,
  agent: AgentConfig,
  input: AgentStartInput,
): Promise<AgentStart> => {
  const tokens = await settleTokens(input, agent);
  if (tokens === undefined) {
    return { kind: 'failed', message: NO_TOKEN };
  }
  return { kind: 'on', handle: await host.start(hostInputOf(input, agent, tokens)) };
};

/**
 * Starts the API if the shell has a host for it. Never throws: a refused start (port taken, no
 * token, an unsafe option) is `failed` with its message. The caller decides what that costs: an
 * instance stops, the user's window goes on without the API.
 */
export const startAgent = async (input: AgentStartInput): Promise<AgentStart> => {
  const { host, agent } = input;
  if (host === undefined || agent === undefined) return { kind: 'off' };
  try {
    return await launch(host, agent, input);
  } catch (error) {
    return { kind: 'failed', message: messageOf(error) };
  }
};
