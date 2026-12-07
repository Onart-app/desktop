/**
 * The routes that run code or steer the window: `POST /eval`, `/eval-main`,
 * `/navigate`, `/window`, `/reload`, `/quit` and `DELETE /lease`. `eval` and `eval-main` are the acting
 * routes of the agent tier; `reload` and `quit` are owner routes (the user's instance needs the
 * owner token). The dispatcher has already judged tier, token, caller and lease.
 */
import { runInMain, runInPage, settleWithin } from './page-eval.ts';
import {
  bodyObject,
  firstRefusal,
  numberIn,
  oneOf,
  refused,
  requiredString,
  unwrap,
} from './params.ts';
import { badRequest, fail, json, ok } from './respond.ts';
import { sleep } from './time.ts';
import { WINDOW_SPOTS, cornerFor } from './window-spot.ts';

import type { EvalMode, EvalOutcome } from './page-eval.ts';
import type { Parsed } from './params.ts';
import type { AgentRuntime, Handler } from './runtime.ts';
import type { AgentResponse } from './types.ts';

/** The attribute the SPA puts on `<html>` once its first route is mounted and `system.status` answered. */
const READY_MARKER = 'data-onart-ready';

/** How long `eval` waits unless the caller says otherwise, and the most it may ask for. */
const EVAL_TIMEOUT_MS = { fallback: 15_000, max: 60_000 } as const;
/** How long `reload` waits for the load event and then the ready marker, together. */
export const RELOAD_TIMEOUT_MS = 10_000;
/** The poll interval for the ready marker. */
const READY_POLL_MS = 100;
/** The quit is answered first and happens after this long (the response must leave the socket). */
export const QUIT_DELAY_MS = 150;

const MODES = ['body', 'expression'] as const;
const MAX_CODE_CHARS = 200_000;

/** The answer for an outcome: a value, `undefined`, or what the code threw (HTTP 200, `ok: false`). */
const outcomeResponse = (mode: EvalMode, outcome: EvalOutcome): AgentResponse => {
  if (outcome.kind === 'value') return ok({ mode, type: 'value', value: outcome.value });
  if (outcome.kind === 'undefined') return ok({ mode, type: 'undefined' });
  return json(200, { ok: false, error: { code: 'threw', mode, ...outcome.error } });
};

const timedOut = (what: string, ms: number): AgentResponse =>
  fail(504, 'timeout', `${what} did not settle within ${String(ms)} ms (the lease was given back)`);

const parseEval = (
  body: unknown,
): { readonly code: string; readonly mode: EvalMode; readonly timeoutMs: number } | string => {
  const source = bodyObject(body);
  if (refused(source)) return source.error;
  const code = requiredString(source.value, 'code', MAX_CODE_CHARS);
  const mode = oneOf(source.value, 'mode', MODES, 'body');
  const timeout = numberIn(source.value, 'timeoutMs', {
    min: 100,
    max: EVAL_TIMEOUT_MS.max,
    fallback: EVAL_TIMEOUT_MS.fallback,
  });
  const problem = firstRefusal(code, mode, timeout);
  if (problem) return problem.error;
  return { code: unwrap(code), mode: unwrap(mode), timeoutMs: Math.trunc(unwrap(timeout)) };
};

/**
 * `POST /eval {code, mode?, timeoutMs?}`: code in the page. `mode` `body` (default): `code` is a
 * function body that may `await` and must `return` its value; `expression`: one expression. The
 * result is serialized inside the page. A thrown error answers `ok: false, error.code "threw"`.
 * A call that never settles (a navigation swallowed it) answers 504 and gives the lease back.
 */
export const evalPage: Handler = async (req, { rt }) => {
  const parsed = parseEval(req.body);
  if (typeof parsed === 'string') return badRequest(parsed);
  const run = runInPage((script) => rt.window.executeJavaScript(script), parsed.code, parsed.mode);
  const settled = await settleWithin(run, parsed.timeoutMs);
  if (settled.timedOut) return timedOut('the page code', parsed.timeoutMs);
  return outcomeResponse(parsed.mode, settled.value);
};

/**
 * `POST /eval-main {code, mode?, timeoutMs?}`: code in the main process as an async function of
 * `ctx` (the shell's ports, the config, the window; not raw Electron singletons). Same modes and
 * timeout rules as `/eval`.
 */
export const evalMain: Handler = async (req, { rt }) => {
  const parsed = parseEval(req.body);
  if (typeof parsed === 'string') return badRequest(parsed);
  const settled = await settleWithin(
    runInMain(rt.evalContext, parsed.code, parsed.mode),
    parsed.timeoutMs,
  );
  if (settled.timedOut) return timedOut('the main-process code', parsed.timeoutMs);
  return outcomeResponse(parsed.mode, settled.value);
};

const hasControlCharacter = (text: string): boolean => {
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
};

const parseHash = (body: unknown): Parsed<string> => {
  const source = bodyObject(body);
  if (refused(source)) return source;
  const hash = requiredString(source.value, 'hash', 2000);
  if (refused(hash)) return hash;
  return hasControlCharacter(hash.value) ? { error: 'hash holds control characters' } : hash;
};

/** `POST /navigate {hash}`: sets `location.hash` (the SPA's router follows it) and answers the result. */
export const navigate: Handler = async (req, { rt }) => {
  const hash = parseHash(req.body);
  if (refused(hash)) return badRequest(hash.error);
  const code = `location.hash = ${JSON.stringify(hash.value)}; return { hash: location.hash, href: location.href };`;
  const run = runInPage((script) => rt.window.executeJavaScript(script), code, 'body');
  const settled = await settleWithin(run, EVAL_TIMEOUT_MS.fallback);
  if (settled.timedOut) return timedOut('the navigation', EVAL_TIMEOUT_MS.fallback);
  return settled.value.kind === 'value'
    ? ok(settled.value.value as object)
    : fail(502, 'navigate-failed', 'the page did not take the hash');
};

const parseSpot = (body: unknown): Parsed<(typeof WINDOW_SPOTS)[number]> => {
  const source = bodyObject(body);
  return refused(source) ? source : oneOf(source.value, 'at', WINDOW_SPOTS, 'center');
};

/**
 * `POST /window {at}`: puts the window where the user can see it or away again (`rig show` / `hide`, plan
 * 6.1i). `at` `center` (default) centres it on the primary display and shows it without taking the focus;
 * `away` moves it back just past the virtual screen, where an instance starts. The answer carries the corner
 * and the window's state after the move.
 */
export const placeWindow: Handler = (req, { rt }) => {
  const at = parseSpot(req.body);
  if (refused(at)) return badRequest(at.error);
  const corner = cornerFor(at.value, rt.window.displays(), rt.window.state().bounds);
  rt.window.moveTo(corner.x, corner.y);
  if (at.value === 'center') rt.window.showInactive();
  return ok({ at: at.value, ...corner, state: rt.window.state() });
};

/** Waits (up to `deadline`) for a `load` event in the events ring after `from`; true when it came. */
const loadedAfter = async (rt: AgentRuntime, from: number, deadline: number): Promise<boolean> => {
  let seen = from;
  while (rt.now() < deadline) {
    const slice = await rt.events.since(seen, deadline - rt.now());
    if (slice.items.some((event) => event.type === 'load')) return true;
    if (slice.seq === seen) return false;
    seen = slice.seq;
  }
  return false;
};

const READY_SCRIPT = `return document.documentElement.getAttribute('${READY_MARKER}') === '1';`;

/** One look at the ready marker; a poll that never settles (the page is mid-navigation) counts as not ready. */
const markerSet = async (rt: AgentRuntime, deadline: number): Promise<boolean> => {
  const run = runInPage((script) => rt.window.executeJavaScript(script), READY_SCRIPT, 'body');
  const answer = await settleWithin(run, Math.max(100, deadline - rt.now()));
  return !answer.timedOut && answer.value.kind === 'value' && answer.value.value === true;
};

const waitForMarker = async (rt: AgentRuntime, deadline: number): Promise<boolean> => {
  while (rt.now() < deadline) {
    if (await markerSet(rt, deadline)) return true;
    await sleep(READY_POLL_MS);
  }
  return false;
};

/** How a reload ended: whether the `load` event came, and the clock when it did and when the ready marker was set. */
interface ReloadResult {
  readonly loaded: boolean;
  readonly ready: boolean;
  readonly loadMs: number;
  readonly readyMs: number;
}

/** Reloads the page and waits for the load event and the DOM ready marker (amendment 6). */
const reloadAndWait = async (rt: AgentRuntime): Promise<ReloadResult> => {
  const startedAt = rt.now();
  const deadline = startedAt + RELOAD_TIMEOUT_MS;
  const mark = rt.events.last();
  rt.window.reload();
  const loaded = await loadedAfter(rt, mark, deadline);
  const loadMs = rt.now() - startedAt;
  const ready = loaded && (await waitForMarker(rt, deadline));
  return { loaded, ready, loadMs, readyMs: rt.now() - startedAt };
};

/** `POST /reload`: reloads the page, then waits for the load event and the DOM ready marker (amendment 6). */
export const reload: Handler = async (_req, { rt }) => {
  const { loaded, ready, loadMs, readyMs } = await reloadAndWait(rt);
  if (ready) return ok({ reloaded: true, loadMs, readyMs });
  return fail(
    504,
    'reload-timeout',
    `the page did not become ready within ${String(RELOAD_TIMEOUT_MS)} ms`,
    {
      loaded,
    },
  );
};

/** `POST /quit`: answers first, then the orderly quit after {@link QUIT_DELAY_MS}. */
export const quit: Handler = (_req, { rt }) => {
  setTimeout(() => {
    rt.window.requestQuit();
  }, QUIT_DELAY_MS);
  return ok({ quitting: true, pid: process.pid });
};

/** `DELETE /lease`: gives the caller's lease back. */
export const releaseLease: Handler = (_req, { rt, caller }) =>
  ok({ released: caller === undefined ? false : rt.lease.release(caller) });
