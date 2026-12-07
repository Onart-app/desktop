/**
 * The agent API's route table and its dispatcher: pure, no sockets. Each route
 * has an access class, and the dispatcher judges tier, owner token, caller name and lease before
 * the handler runs:

 * - `public`: `GET /health`, no token (the fleet scan reads it).
 * - `look`: read-only; both tiers answer it.
 * - `caller`: read-only but keyed by the caller's name (`DELETE /lease`).
 * - `act`: changes state or runs code; the agent tier only (the user's window answers 403 `tier`),
 *   needs `x-onart-agent` (400 `caller-required`, amendment 13) and takes the lease (423 when held).
 * - `owner`: `reload` and `quit`; in an agent instance they act like `act`, in the user's window they
 *   also need the owner token (403 `owner-token`), because quit stops his studio.

 * Besides its class a route may read what the window shows (`readsWindow`): a shot, an inspect, the console, the metrics (its
 * address names session ids), the events.
 * The user's window refuses those with 409 `CONFLICT` (`details.reason: 'anonymous'`) while his anonymous session may
 * live: whoever reads the token file could otherwise read the session off the screen. An instance of an
 * agent's own studio is not affected.
 */
import { fail, messageOf } from './respond.ts';
import { consoleLog, events, health, logs, metrics } from './handlers-look.ts';
import {
  evalMain,
  evalPage,
  navigate,
  placeWindow,
  quit,
  releaseLease,
  reload,
} from './handlers-page.ts';
import { inspect, input, rawCdp, viewport } from './handlers-cdp.ts';
import { shot } from './handlers-shot.ts';
import { LEASE_TTL_SEC } from './lease.ts';

import type { AgentRuntime, Handler } from './runtime.ts';
import type { AgentRequest, AgentResponse } from './types.ts';

/** Who may call a route; see the file header. */
export type RouteAccess = 'public' | 'look' | 'caller' | 'act' | 'owner';

/** One row of the route table. */
export interface RouteDef {
  readonly method: 'GET' | 'POST' | 'DELETE';
  readonly path: string;
  readonly access: RouteAccess;
  readonly handler: Handler;
  /** Reads what the window shows (pixels, text, console): refused on the user's window while his anonymous session lives. */
  readonly readsWindow?: true;
}

/** The table. Order is documentation only; lookup is by method and path. */
export const ROUTES: readonly RouteDef[] = [
  { method: 'GET', path: '/health', access: 'public', handler: health },
  { method: 'GET', path: '/shot', access: 'look', handler: shot, readsWindow: true },
  { method: 'POST', path: '/inspect', access: 'look', handler: inspect, readsWindow: true },
  { method: 'GET', path: '/console', access: 'look', handler: consoleLog, readsWindow: true },
  { method: 'GET', path: '/metrics', access: 'look', handler: metrics, readsWindow: true },
  { method: 'GET', path: '/logs', access: 'look', handler: logs },
  // the ring holds the page's console errors and its addresses
  { method: 'GET', path: '/events', access: 'look', handler: events, readsWindow: true },
  { method: 'DELETE', path: '/lease', access: 'caller', handler: releaseLease },
  { method: 'POST', path: '/eval', access: 'act', handler: evalPage },
  { method: 'POST', path: '/eval-main', access: 'act', handler: evalMain },
  { method: 'POST', path: '/navigate', access: 'act', handler: navigate },
  { method: 'POST', path: '/window', access: 'act', handler: placeWindow },
  { method: 'POST', path: '/input', access: 'act', handler: input },
  { method: 'POST', path: '/viewport', access: 'act', handler: viewport },
  { method: 'POST', path: '/cdp', access: 'act', handler: rawCdp },
  { method: 'POST', path: '/reload', access: 'owner', handler: reload },
  { method: 'POST', path: '/quit', access: 'owner', handler: quit },
];

/** A caller name: letters, digits, dot, dash, underscore; at most 40 characters. */
const CALLER = /^[A-Za-z0-9._-]{1,40}$/;

const find = (method: string, path: string): RouteDef | undefined =>
  ROUTES.find((route) => route.method === method && route.path === path);

/** Whether a request needs no token (only `GET /health`). */
export const isPublicRoute = (method: string, path: string): boolean =>
  find(method, path)?.access === 'public';

const needsCaller = (access: RouteAccess): boolean =>
  access === 'caller' || access === 'act' || access === 'owner';

const takesLease = (access: RouteAccess): boolean => access === 'act' || access === 'owner';

/** What the user's window refuses, by access class: acting routes outright, owner routes without the owner token. */
const LEAD_REFUSALS: Partial<
  Record<RouteAccess, (route: RouteDef, req: AgentRequest) => AgentResponse | undefined>
> = {
  act: (route) =>
    fail(
      403,
      'tier',
      `${route.method} ${route.path} acts on the page; the user's window only answers look routes`,
    ),
  owner: (route, req) =>
    req.owner
      ? undefined
      : fail(
          403,
          'owner-token',
          `${route.method} ${route.path} on the user's window needs the owner token`,
        ),
};

const tierRefusal = (
  route: RouteDef,
  req: AgentRequest,
  rt: AgentRuntime,
): AgentResponse | undefined =>
  rt.identity.tier === 'lead' ? LEAD_REFUSALS[route.access]?.(route, req) : undefined;

const callerRefusal = (route: RouteDef, req: AgentRequest): AgentResponse | undefined => {
  if (!needsCaller(route.access)) return undefined;
  if (req.caller === undefined) {
    return fail(400, 'caller-required', 'send your name in the x-onart-agent header');
  }
  return CALLER.test(req.caller)
    ? undefined
    : fail(
        400,
        'bad-caller',
        'x-onart-agent is letters, digits, dot, dash or underscore, up to 40',
      );
};

/** The refusal for a request this tier or this caller may not make, or undefined when it may. */
const judge = (route: RouteDef, req: AgentRequest, rt: AgentRuntime): AgentResponse | undefined =>
  tierRefusal(route, req, rt) ?? callerRefusal(route, req);

/**
 * 409 `CONFLICT` (`details.reason: 'anonymous'`) for a route that reads the user's window while his anonymous session may
 * live; undefined for any other route or window.
 */
const sessionRefusal = async (
  route: RouteDef,
  rt: AgentRuntime,
): Promise<AgentResponse | undefined> => {
  if (route.readsWindow !== true || rt.identity.tier !== 'lead') return undefined;
  if (!(await rt.sessionLives())) return undefined;
  return fail(
    409,
    'CONFLICT',
    `${route.method} ${route.path} reads the user's window, and his anonymous session lives (or the studio does not answer); look at an instance of your own studio instead`,
    { details: { reason: 'anonymous' } },
  );
};

/** Tells the page's strip and the events ring that someone is calling (not for the public `/health`). */
const announce = (rt: AgentRuntime, route: RouteDef, caller: string | undefined): void => {
  if (route.access === 'public') return;
  const name = caller ?? 'anon';
  const call = `${route.method} ${route.path}`;
  rt.window.notifyActivity({ name, at: rt.now(), ttlSec: LEASE_TTL_SEC, call });
  // The long-poll of /events would flood its own ring.
  if (route.path !== '/events') rt.events.push({ type: 'agent-activity', detail: { name, call } });
};

/** 423 when another caller holds the lease of an acting route; undefined when the caller has it now. */
const leaseRefusal = (
  rt: AgentRuntime,
  route: RouteDef,
  caller: string | undefined,
): AgentResponse | undefined => {
  if (!takesLease(route.access) || caller === undefined) return undefined;
  const lease = rt.lease.acquire(caller);
  if (lease.granted) return undefined;
  const message = `${lease.holder} holds this instance for ${String(lease.ttlSec)} s`;
  return {
    ...fail(423, 'busy', message, { holder: lease.holder, ttlSec: lease.ttlSec }),
    headers: { 'retry-after': String(lease.ttlSec) },
  };
};

/**
 * Announces the call, takes the lease and runs the handler; a handler's throw is a 500. A call that did not settle in time
 * (504: a navigation swallowed it, the page hangs) gives the lease back: a wedged call must not block the others.
 */
const serve = async (
  rt: AgentRuntime,
  route: RouteDef,
  req: AgentRequest,
): Promise<AgentResponse> => {
  announce(rt, route, req.caller);
  const busy = leaseRefusal(rt, route, req.caller);
  if (busy !== undefined) return busy;
  const caller = req.caller;
  try {
    const answer = await route.handler(req, { rt, caller });
    if (answer.status === 504 && caller !== undefined) rt.lease.release(caller);
    return answer;
  } catch (error) {
    return fail(500, 'internal', messageOf(error));
  }
};

/** Serves `route`, and asks about the session again after: a look can outlast the question (`/events` waits up to 30 s), and a session started meanwhile may be in its answer. */
const serveOutsideSession = async (
  rt: AgentRuntime,
  route: RouteDef,
  req: AgentRequest,
): Promise<AgentResponse> => {
  const answer = await serve(rt, route, req);
  return (await sessionRefusal(route, rt)) ?? answer;
};

/** A dispatcher over `rt`: one request in, one response out. */
export const createDispatcher =
  (rt: AgentRuntime): ((req: AgentRequest) => Promise<AgentResponse>) =>
  async (req) => {
    const route = find(req.method, req.path);
    if (route === undefined) return fail(404, 'not-found', `no route ${req.method} ${req.path}`);
    const refusal = judge(route, req, rt) ?? (await sessionRefusal(route, rt));
    return refusal ?? (await serveOutsideSession(rt, route, req));
  };
