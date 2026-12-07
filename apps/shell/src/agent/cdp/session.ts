/**
 * The DevTools-protocol session: attaches `webContents.debugger` once, lazily,
 * at the first CDP-backed request, enables the domains the routes read, and attaches again after
 * the debugger went away (a render process lost, DevTools opened). In-process only: no remote
 * debugging port exists anywhere.
 */
import { settleWithin } from '../page-eval.ts';
import { CDP_NO_ANSWER } from '../respond.ts';

import type { DebuggerPort } from '../../ports.ts';

/** The domains switched on after an attach, in order (`CSS` needs `DOM`). */
const DOMAINS = ['Runtime', 'Log', 'DOM', 'CSS', 'Page'] as const;

/**
 * How long one protocol call may take before `send` rejects: a page that is navigating or hung never answers, and the call
 * would hold its route (and the caller's lease) for ever. Under the lease's 20 s, so the route answers before the lease runs out.
 */
export const CDP_TIMEOUT_MS = 15_000;

/** `work`, or a rejection naming `what` when it has not settled within `ms` (the work itself cannot be cancelled and runs on). */
const answerWithin = async <T>(what: string, work: Promise<T>, ms: number): Promise<T> => {
  const settled = await settleWithin(work, ms);
  if (settled.timedOut) throw new Error(`${what} ${CDP_NO_ANSWER} ${String(ms)} ms`);
  return settled.value;
};

/** Parameters of a protocol call. */
export type CdpParams = Readonly<Record<string, unknown>>;

/** The session the routes talk through. */
export interface CdpSession {
  /** Attaches and enables the domains if that has not happened (or was undone); safe to call at any time. */
  ensure(): Promise<void>;
  /**
   * One protocol call; attaches first. Rejects with the protocol's message, or when the page has not answered within
   * `timeoutMs` (`CDP_TIMEOUT_MS` unless the caller names another; the call itself cannot be cancelled and runs on).
   */
  send(method: string, params?: CdpParams, timeoutMs?: number): Promise<unknown>;
  /** Hears the protocol's events (the console, drags); the returned function stops listening. */
  onEvent(handler: (method: string, params: unknown) => void): () => void;
  /** Hears the debugger going away, so emulation state kept elsewhere can be forgotten. */
  onReset(handler: () => void): void;
  /** Detaches (the server is stopping). */
  stop(): void;
}

/** Options of {@link createCdpSession}. */
export interface CdpSessionOptions {
  /** Turn focus emulation on after an attach (agent instances: an inactive window is not focused, amendment 7). */
  readonly focusEmulation: boolean;
}

/** A session over `port`. */
export const createCdpSession = (port: DebuggerPort, options: CdpSessionOptions): CdpSession => {
  let ready: Promise<void> | undefined;
  const eventHandlers: ((method: string, params: unknown) => void)[] = [];
  const resetHandlers: (() => void)[] = [];

  const start = async (): Promise<void> => {
    if (!port.isAttached()) await port.attach();
    for (const domain of DOMAINS) await port.send(`${domain}.enable`);
    if (options.focusEmulation) {
      await port.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    }
  };

  const ensure = (): Promise<void> => {
    if (ready === undefined || !port.isAttached()) {
      const attempt = answerWithin('the debugger start', start(), CDP_TIMEOUT_MS);
      ready = attempt;
      // A failed or hung attach must not be remembered: the next request tries again.
      attempt.catch(() => {
        if (ready === attempt) ready = undefined;
      });
    }
    return ready;
  };

  port.onEvent((method, params) => {
    for (const handler of eventHandlers) handler(method, params);
  });
  port.onDetach(() => {
    ready = undefined;
    for (const handler of resetHandlers) handler();
  });

  return {
    ensure,
    send: (method, params, timeoutMs = CDP_TIMEOUT_MS) =>
      answerWithin(
        method,
        ensure().then(() => port.send(method, params)),
        timeoutMs,
      ),
    onEvent: (handler) => {
      eventHandlers.push(handler);
      return () => {
        const at = eventHandlers.indexOf(handler);
        if (at >= 0) eventHandlers.splice(at, 1);
      };
    },
    onReset: (handler) => {
      resetHandlers.push(handler);
    },
    stop: () => {
      ready = undefined;
      if (port.isAttached()) port.detach();
    },
  };
};
