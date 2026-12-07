/**
 * What every route handler may use: the instance's identity, the window and the
 * DevTools door, the rings, the viewport state and the clocks. `index.ts` builds one per server;
 * tests build it from the fakes. Handlers take it as an argument; nothing reaches for a global.
 */
import type { AgentPort } from '../ports.ts';
import type { ConsoleEntry } from './cdp/console.ts';
import type { CdpSession } from './cdp/session.ts';
import type { ViewportState } from './cdp/viewport.ts';
import type { Lease } from './lease.ts';
import type { Ring } from './ring.ts';
import type { AgentRequest, AgentResponse, AgentTier } from './types.ts';

/** The names of the shell events in the `/events` ring. */
export type ShellEventType =
  | 'load'
  | 'navigate'
  | 'render-gone'
  | 'unresponsive'
  | 'responsive'
  | 'console-error'
  | 'emulate-failed'
  | 'studio-down'
  | 'studio-up'
  | 'agent-activity';

/** One entry of the `/events` ring (the ring adds `seq` and `ts`). */
export interface ShellEvent {
  readonly type: ShellEventType;
  readonly detail?: Readonly<Record<string, unknown>>;
}

/** The fixed facts of one instance. */
export interface AgentIdentity {
  /** `lead`: slot 0, look routes only. `agent`: slots 1-9, everything. */
  readonly tier: AgentTier;
  /** The instance name (`lead`, or the broker's name for an agent instance). */
  readonly name: string;
  /** 0 for the user's window, 1-9 for an agent instance. */
  readonly slot: number;
  /** The studio data dir; the log routes read fixed files below it, never a path from a request. */
  readonly dataDir: string;
  /** The build id of this bundle. */
  readonly build: string;
  /** The studio's URL now (it can change after a restart). */
  readonly studioUrl: () => string;
}

/** Everything a handler needs. */
export interface AgentRuntime {
  readonly identity: AgentIdentity;
  /** The port the server really listens on (the caller asked for 0 in tests). */
  readonly agentPort: () => number;
  readonly window: AgentPort;
  readonly cdp: CdpSession;
  readonly events: Ring<ShellEvent>;
  readonly console: Ring<ConsoleEntry>;
  readonly viewport: ViewportState;
  readonly lease: Lease;
  /** Whether the user's anonymous session may live: the user's window then refuses the routes that read it. */
  readonly sessionLives: () => Promise<boolean>;
  /** The last lines of a text file; an empty string for a missing one. */
  readonly readLog: (file: string, lines: number) => Promise<string>;
  /** The `ctx` of `POST /eval-main`: the shell's ports, not raw Electron singletons. */
  readonly evalContext: unknown;
  /** The clock in epoch milliseconds. */
  readonly now: () => number;
  readonly startedAt: number;
}

/** What a handler learns besides the request. */
export interface HandlerContext {
  readonly rt: AgentRuntime;
  /** The caller's name; undefined on a look route sent without one. */
  readonly caller: string | undefined;
}

/** One route's work, after the dispatcher judged tier, owner token, caller and lease. */
export type Handler = (
  req: AgentRequest,
  ctx: HandlerContext,
) => Promise<AgentResponse> | AgentResponse;
