import { parseArgs } from 'node:util';

import { DEFAULT_MCP_PORT, MCP_PORT_BUSY_EXIT, mcpUrl } from '@onart/contracts';
import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { DEFAULT_TIMEOUT_MS } from '../studio-call.ts';

import { defaultAuthor } from './author.ts';
import { startMcpHttp } from './http.ts';
import { buildServer } from './server.ts';
import { MCP_OFF_EXIT, MCP_OFF_LINE, studioSwitch } from './switch.ts';

import type { CliEnvironment } from '../environment.ts';
import type { ServerSettings } from './server.ts';
import type { McpSwitch } from './switch.ts';
import type { Transport } from '@modelcontextprotocol/server';

/** What `onart mcp` was given. */
interface McpArgs {
  readonly author?: string;
  readonly timeoutMs: number;
  /** `--http`: the Streamable HTTP form the studio supervises; absent: stdio. */
  readonly http?: true;
  /** `--tools`: the twelve tools instead of the one `onart` tool. */
  readonly allTools?: true;
  /** `--port` of the HTTP form; `DEFAULT_MCP_PORT` when `--http` names none. */
  readonly port?: number;
}

/** What `serveMcp` reads and ends the process through; the process's own by default, a test brings its own. */
export interface McpWire {
  /** The leash: the client closing it, or the studio letting go of it, ends the session. */
  readonly stdin?: NodeJS.ReadableStream;
  /** Ends the process once an `--http` server is closed (a pending request must not keep it alive). */
  readonly endProcess?: ((code: number) => void) | undefined;
  /** Replaces the process's stdio as the stdio session's transport (a test's in-memory pair). */
  readonly transport?: Transport | undefined;
}

const USAGE =
  'usage: onart mcp [--tools] [--author agent:<name>] [--timeout <ms>] [--http [--port <port>]]';

/** What `onart mcp --help` prints (the same layer 2 as the other commands; `mcp` is not a commander command, it must never print JSON on stdout). */
const MCP_HELP = `${USAGE}
serve the app to an MCP client over stdio; one tool, onart, takes the command text
--tools  serve the twelve older tools instead of the one
--author agent:<name>  who signs the work (default: the project folder)
--timeout <ms>  how long a read of the studio may take
--http [--port <port>]  Streamable HTTP on 127.0.0.1, the form the studio supervises
`;

/** The `--port` value as a port number (0 asks for a free one). @throws {RangeError} when it is not one. */
function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new RangeError(`--port "${value}" is not a port number`);
  }
  return port;
}

/** The `--timeout` value as whole milliseconds. @throws {RangeError} when it is not one. */
function parseTimeout(value: string | undefined): number {
  if (value === undefined) {
    return DEFAULT_TIMEOUT_MS;
  }
  const timeoutMs = Number(value);
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError(`--timeout "${value}" is not a whole number of milliseconds`);
  }
  return timeoutMs;
}

/** The raw values of the options `onart mcp` knows. @throws {TypeError} for one it does not know. */
function readOptions(args: readonly string[]) {
  return parseArgs({
    args: [...args],
    strict: true,
    allowPositionals: false,
    options: {
      author: { type: 'string' },
      timeout: { type: 'string' },
      http: { type: 'boolean' },
      tools: { type: 'boolean' },
      port: { type: 'string' },
    },
  }).values;
}

/** The `--http` part of the arguments: nothing for stdio, else `http` and the port (the default when none is named). */
function httpArgs(
  http: boolean | undefined,
  port: string | undefined,
): Pick<McpArgs, 'http' | 'port'> {
  if (port !== undefined && http !== true) {
    throw new TypeError('--port needs --http');
  }
  return http === true
    ? { http: true, port: port === undefined ? DEFAULT_MCP_PORT : parsePort(port) }
    : {};
}

/**
 * `[--author agent:<name>] [--timeout <ms>] [--http [--port <port>]]`.
 * @throws {RangeError} for an option it does not know or a value that does not fit; `--port` needs `--http`.
 */
export function parseMcpArgs(args: readonly string[]): McpArgs {
  try {
    const { author, timeout, http, port, tools } = readOptions(args);
    return {
      ...(tools === true && { allTools: true as const }),
      ...(author !== undefined && { author }),
      timeoutMs: parseTimeout(timeout),
      ...httpArgs(http, port),
    };
  } catch (error) {
    throw new RangeError(`${error instanceof Error ? error.message : String(error)}; ${USAGE}`, {
      cause: error,
    });
  }
}

/**
 * Sends `console.log` / `info` / `debug` to stderr: stdout carries JSON-RPC only, and a dependency
 * that printed there would break the framing.
 */
function keepStdoutClean(): void {
  console.log = console.error;
  console.info = console.error;
  console.debug = console.error;
}

/** Resolves when `stdin` ends or closes: the client left, or the studio that holds it as a leash let go. */
const stdinEnded = (stdin: NodeJS.ReadableStream): Promise<void> =>
  new Promise<void>((resolve) => {
    stdin.once('end', resolve);
    stdin.once('close', resolve);
    stdin.resume();
  });

/**
 * Lets what the SDK wrote reach stdout before the process goes on: the replies sit in the pipe's buffer until a write issued
 * after them completes.
 */
const flushed = (): Promise<void> =>
  new Promise<void>((resolve) => {
    setTimeout(() => {
      process.stdout.write('', () => {
        resolve();
      });
    }, 20);
  });

/**
 * `onart mcp --http`: the tools over Streamable HTTP on 127.0.0.1 until stdin ends (the studio's leash). Returns 0 after a
 * clean end, `MCP_PORT_BUSY_EXIT` (12) when the port is taken, 1 for any other failure to listen.
 */
async function serveHttp(
  port: number,
  settings: ServerSettings,
  io: CliEnvironment,
  leash: { stdin: NodeJS.ReadableStream; endProcess?: ((code: number) => void) | undefined },
): Promise<number> {
  const { stdin, endProcess } = leash;
  let running;
  try {
    running = await startMcpHttp({
      port,
      settings,
      log: (line) => {
        io.stderr(`${line}\n`);
      },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    io.stderr(`onart mcp: cannot listen on 127.0.0.1:${String(port)}: ${reason}\n`);
    return (error as NodeJS.ErrnoException).code === 'EADDRINUSE' ? MCP_PORT_BUSY_EXIT : 1;
  }
  io.stderr(`onart mcp: listening on ${mcpUrl(running.port)}\n`);
  await stdinEnded(stdin);
  await running.close();
  // a pending studio request or timer may keep the event loop alive past the leash: the supervisor must not wait for it
  endProcess?.(0);
  return 0;
}

/**
 * `onart mcp` over stdio, the switch on: serves until the client closes stdin or a call finds the switch off (then the refusal is let out
 * before the pipe closes). Returns 0.
 */
async function serveStdioSession(
  settings: ServerSettings,
  gate: McpSwitch,
  io: CliEnvironment,
  { stdin, transport }: { stdin: NodeJS.ReadableStream; transport: Transport | undefined },
): Promise<number> {
  const ended = stdinEnded(stdin);
  let switchOff = (): void => undefined;
  const off = new Promise<void>((resolve) => {
    switchOff = resolve;
  });
  const served: ServerSettings = { ...settings, gate, onSwitchOff: switchOff };
  const handle = serveStdio(() => buildServer(served), {
    ...(transport && { transport }),
    onerror: (error) => {
      io.stderr(`onart mcp: ${error.message}\n`);
    },
  });
  const reason = await Promise.race([
    ended.then(() => 'client' as const),
    off.then(() => 'off' as const),
  ]);
  if (reason === 'off') {
    io.stderr(`onart mcp: MCP was switched off in the studio; the session ends.\n`);
    await flushed();
  }
  await handle.close();
  return 0;
}

/**
 * `onart mcp`: serves the studio's tools until the client closes stdin. Over stdio (the default) nothing but the SDK writes to stdout;
 * the log goes to stderr. A stdio session is served only while the switch in Settings → Agent is on: it asks the studio at its start
 * (off: one stderr line and `MCP_OFF_EXIT`), before each call and while a call waits (off: the call ends with `FORBIDDEN`, the session
 * ends, the jobs it started run on). `--http` is the form the studio supervises (see {@link serveHttp}). `transport` replaces the
 * process's own stdio (a test's in-memory pair, no process to start). Returns the process exit code
 * (0 after a clean end, 1 for a bad command line).
 */
export async function serveMcp(
  args: readonly string[],
  io: CliEnvironment,
  { stdin = process.stdin, endProcess, transport }: McpWire = {},
): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout(MCP_HELP);
    return 0;
  }
  keepStdoutClean();
  let parsed: McpArgs;
  let settings: ServerSettings;
  try {
    parsed = parseMcpArgs(args);
    settings = {
      io,
      timeoutMs: parsed.timeoutMs,
      author: defaultAuthor(io.env, parsed.author),
      ...(parsed.allTools === true && { allTools: true }),
    };
  } catch (error) {
    io.stderr(`onart mcp: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  if (parsed.http === true) {
    return serveHttp(parsed.port ?? DEFAULT_MCP_PORT, settings, io, { stdin, endProcess });
  }
  const gate = studioSwitch(io, parsed.timeoutMs);
  if (await gate.isOff()) {
    io.stderr(`${MCP_OFF_LINE}\n`);
    return MCP_OFF_EXIT;
  }
  return serveStdioSession(settings, gate, io, { stdin, transport });
}
