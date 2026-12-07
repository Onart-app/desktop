/**
 * A ready agent runtime on the fakes for the route tests: the fake window and door,
 * the rings, a clock a test moves, and a `call` that sends a request through the dispatcher.
 * Only test files import this file.
 */
import vm from 'node:vm';

import { createConsoleRing } from '../agent/cdp/console.ts';
import { createCdpSession } from '../agent/cdp/session.ts';
import { createViewportState } from '../agent/cdp/viewport.ts';
import { createLease } from '../agent/lease.ts';
import { recordPageEvents } from '../agent/page-events.ts';
import { createRing } from '../agent/ring.ts';
import { createDispatcher } from '../agent/routes.ts';
import { fakeAgentWindow, fakeDebugger } from './fakes-agent.ts';

import type { AgentRuntime, ShellEvent } from '../agent/runtime.ts';
import type { AgentRequest, AgentResponse, AgentTier } from '../agent/types.ts';
import type { FakeAgentWindow, FakeDebugger } from './fakes-agent.ts';

/** The pieces of a harness. */
export interface AgentHarness {
  readonly rt: AgentRuntime;
  readonly window: FakeAgentWindow;
  readonly door: FakeDebugger;
  /** Moves the clock by `ms`. */
  advance(ms: number): void;
  /** The log files `readLog` was asked for. */
  readonly logsRead: string[];
  /** What `sessionLives` answers (false: no anonymous session); a test sets `lives`, and `asked` counts the questions. */
  readonly session: { lives: boolean; asked: number };
  /** Sends a request through the dispatcher. */
  call(
    method: string,
    path: string,
    options?: {
      readonly body?: unknown;
      readonly caller?: string;
      readonly owner?: boolean;
      readonly query?: Record<string, string>;
    },
  ): Promise<AgentResponse>;
}

/** The parsed JSON of a response. */
export const bodyJson = (response: AgentResponse): Record<string, unknown> =>
  JSON.parse(String(response.body)) as Record<string, unknown>;

/** The `error.code` of a refusal. */
export const errorCode = (response: AgentResponse): unknown =>
  (bodyJson(response).error as { code?: unknown } | undefined)?.code;

/**
 * A harness for an instance of `tier` (default `agent`). `realClock` makes the clock `Date.now`, which
 * vitest's fake timers move together with `setTimeout`; otherwise the clock moves only with `advance`.
 */
export const agentHarness = (
  tier: AgentTier = 'agent',
  options: { readonly realClock?: boolean } = {},
): AgentHarness => {
  let clock = 1_000_000;
  const now = (): number => (options.realClock === true ? Date.now() : clock);
  const window = fakeAgentWindow();
  const door = fakeDebugger();
  const logsRead: string[] = [];
  const session = { lives: false, asked: 0 };
  const rt: AgentRuntime = {
    identity: {
      tier,
      name: tier === 'lead' ? 'lead' : 'a1',
      slot: tier === 'lead' ? 0 : 1,
      dataDir: 'E:\\scratch\\data',
      build: 'dev',
      studioUrl: () => 'http://127.0.0.1:9271',
    },
    agentPort: () => 9261,
    window,
    cdp: createCdpSession(door, { focusEmulation: tier === 'agent' }),
    events: createRing<ShellEvent>(500, now),
    console: createConsoleRing(now),
    viewport: createViewportState(),
    lease: createLease(now),
    sessionLives: () => {
      session.asked += 1;
      return Promise.resolve(session.lives);
    },
    readLog: (file) => {
      logsRead.push(file);
      return Promise.resolve('line one\nline two');
    },
    evalContext: { answer: 42 },
    now,
    startedAt: now() - 5000,
  };
  recordPageEvents(window, rt.events);
  const dispatch = createDispatcher(rt);
  return {
    rt,
    window,
    door,
    logsRead,
    session,
    advance: (ms) => {
      clock += ms;
    },
    call: (method, path, request = {}) => {
      const built: AgentRequest = {
        method,
        path,
        query: new URLSearchParams(request.query),
        body: request.body,
        caller: request.caller,
        owner: request.owner ?? false,
      };
      return dispatch(built);
    },
  };
};

/** Answers `executeJavaScript` by running the script in a bare V8 context, like a page would. */
export const pageThatRuns = (h: AgentHarness, globals: object = {}): void => {
  const context = vm.createContext({ ...globals });
  h.window.onScript = (script) => Promise.resolve(vm.runInContext(script, context));
};

/** What the page script answers to «is the ready marker set»: yes. */
export const READY = JSON.stringify({ t: 'value', v: true });
/** ... and: not yet. */
export const NOT_READY = JSON.stringify({ t: 'value', v: false });
