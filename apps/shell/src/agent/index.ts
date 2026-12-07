/**
 * The agent API's entry: `startAgentServer` builds the runtime over the shell's
 * ports, listens on 127.0.0.1 and returns a handle. It never reaches Electron itself; the shell
 * (dev layout only, `--agent-port` given, not packaged: two locks) hands it an {@link AgentPort}
 * and a {@link DebuggerPort}. Quit order: the caller `stop`s it before the app exits.
 */

import { isReservedPort } from '@onart/contracts/light';

import { consoleEntryOf, createConsoleRing } from './cdp/console.ts';
import { createCdpSession } from './cdp/session.ts';
import { createViewportState, emulateAtStart, forgetViewport } from './cdp/viewport.ts';
import { createAgentHttp } from './http.ts';
import { createLease } from './lease.ts';
import { readLogTail } from './log-files.ts';
import { recordPageEvents } from './page-events.ts';
import { createRing } from './ring.ts';
import { createDispatcher, isPublicRoute } from './routes.ts';
import { MIN_TOKEN_CHARS } from './secrets.ts';
import { watchSession } from './session-watch.ts';

import type { AgentPort, DebuggerPort } from '../ports.ts';
import type { ShellLog } from '../shell-log.ts';
import type { Ring } from './ring.ts';
import type { EmulationTools } from './cdp/viewport.ts';
import type { AgentIdentity, ShellEvent } from './runtime.ts';

/** How many shell events the ring keeps. */
const EVENT_RING_CAP = 500;

/** What `startAgentServer` is given. */
export interface AgentServerOptions {
  readonly identity: AgentIdentity;
  /** The port to listen on; 0 picks a free one (tests). */
  readonly port: number;
  /** The token every request but `GET /health` carries (at least {@link MIN_TOKEN_CHARS} characters). */
  readonly token: string;
  /**
   * Whether the user's anonymous session may live: asked before a route that reads the user's window
   * (`RouteDef.readsWindow`) runs. An instance of an agent's own studio passes a function that says false. On the user's
   * window it is also asked every second, and the console and events rings are wiped while a session lives and when it ends
   * (`watchSession`): the page's console errors and addresses must not outlive the session.
   */
  readonly sessionLives: () => Promise<boolean>;
  /** The owner token of the user's window (reload and quit there); different from `token`. */
  readonly ownerToken?: string;
  readonly window: AgentPort;
  readonly debugger: DebuggerPort;
  /**
   * The content size the window could not be given on this display (`planWindow`): the page is emulated
   * at it from the start and shots go through `Page.captureScreenshot`. Absent: the window's own size.
   */
  readonly emulate?: { readonly width: number; readonly height: number };
  /** The `ctx` of `POST /eval-main`. */
  readonly evalContext: unknown;
  /** The clock in epoch milliseconds (tests). */
  readonly now?: () => number;
  /** Reads the end of a log file (tests); default: the file system. */
  readonly readLog?: (file: string, lines: number) => Promise<string>;
  /** The shell's own log: every answer of status 400 or more is written to it. */
  readonly log?: ShellLog;
}

/** A running agent server. */
export interface AgentServer {
  /** The port it listens on. */
  readonly port: number;
  /** Adds a shell event to the `/events` ring (the studio went down or up, ...). */
  record(event: ShellEvent): void;
  /** Epoch milliseconds of the last authorized request; 0 before any (the idle guard reads it). */
  lastRequestAt(): number;
  /** Stops listening, drops open connections and detaches the debugger. */
  stop(): Promise<void>;
}

const isPort = (port: number): boolean => Number.isInteger(port) && port >= 0 && port <= 65_535;

const portProblem = (port: number): string | undefined => {
  if (!isPort(port)) return `port ${String(port)} is not a port`;
  return isReservedPort(port)
    ? `port ${String(port)} is in the range reserved for other programs`
    : undefined;
};

const tokenProblem = (token: string): string | undefined =>
  token.length < MIN_TOKEN_CHARS
    ? `the token is shorter than ${String(MIN_TOKEN_CHARS)} characters`
    : undefined;

const ownerProblem = (token: string, owner: string | undefined): string | undefined => {
  if (owner === undefined) return undefined;
  return owner.length < MIN_TOKEN_CHARS || owner === token
    ? 'the owner token must be a second, long secret'
    : undefined;
};

/** The first thing wrong with the options, or undefined. */
const problemWith = (options: AgentServerOptions): string | undefined =>
  portProblem(options.port) ??
  tokenProblem(options.token) ??
  ownerProblem(options.token, options.ownerToken);

/**
 * Attaches the debugger now so the console ring holds what the page said from the start (a failure is
 * retried per request), and emulates `size` when the shell asked for it: that attaches as it sends, and a
 * failure is recorded as an event, because nothing retries it (the shots then show the window's own size).
 * The server never waits for it (see `startAgentServer`).
 */
const attachFirst = async (
  tools: EmulationTools,
  size: AgentServerOptions['emulate'],
  events: Ring<ShellEvent>,
): Promise<void> => {
  if (size === undefined) {
    tools.cdp.ensure().catch(() => undefined);
    return;
  }
  try {
    await emulateAtStart(tools, size);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    events.push({ type: 'emulate-failed', detail: { text: text.slice(0, 500) } });
  }
};

/** Starts the server; rejects when the options are unsafe or the port is taken. */
export const startAgentServer = async (options: AgentServerOptions): Promise<AgentServer> => {
  const problem = problemWith(options);
  if (problem !== undefined) throw new Error(`agent API refused to start: ${problem}`);
  const now = options.now ?? Date.now;
  const events = createRing<ShellEvent>(EVENT_RING_CAP, now);
  const consoleRing = createConsoleRing(now);
  const viewport = createViewportState();
  const cdp = createCdpSession(options.debugger, {
    focusEmulation: options.identity.tier === 'agent',
  });
  cdp.onEvent((method, params) => {
    const entry = consoleEntryOf(method, params);
    if (entry === undefined) return;
    consoleRing.push(entry);
    if (entry.level === 'error')
      events.push({ type: 'console-error', detail: { text: entry.text.slice(0, 500) } });
  });
  // The debugger going away undoes every emulation override with it. Not while the server stops: a page call
  // would attach the debugger again.
  let stopping = false;
  cdp.onReset(() => {
    if (stopping) Object.assign(viewport, createViewportState());
    else forgetViewport(cdp, viewport);
  });
  recordPageEvents(options.window, events);

  const watch =
    options.identity.tier === 'lead'
      ? watchSession(options.sessionLives, () => {
          events.clear();
          consoleRing.clear();
        })
      : undefined;

  let port = options.port;
  const dispatch = createDispatcher({
    identity: options.identity,
    agentPort: () => port,
    window: options.window,
    cdp,
    events,
    console: consoleRing,
    viewport,
    lease: createLease(now),
    sessionLives: watch?.sessionLives ?? options.sessionLives,
    readLog: options.readLog ?? readLogTail,
    evalContext: options.evalContext,
    now,
    startedAt: now(),
  });
  const http = createAgentHttp({
    token: options.token,
    ownerToken: options.ownerToken,
    isPublic: isPublicRoute,
    dispatch,
    onRefusal: (refusal) => {
      if (refusal.status >= 500) options.log?.error('agent-api-error', { ...refusal });
      else options.log?.warn('agent-api-refused', { ...refusal });
    },
  });
  port = await http.listen(options.port);
  // Not awaited: the page has no renderer until the shell loads it, which it does only after this returns, so a
  // protocol call made now settles once the page loads (an awaited emulation deadlocked a --scale 2 instance).
  void attachFirst({ cdp, window: options.window, state: viewport }, options.emulate, events);
  return {
    port,
    record: (event) => {
      events.push(event);
    },
    lastRequestAt: () => http.lastRequestAt(),
    stop: async () => {
      stopping = true;
      watch?.stop();
      events.dispose();
      consoleRing.dispose();
      cdp.stop();
      await http.close();
    },
  };
};
