/**
 * Builders for the agent API's answers: `{ ok: true, ... }` for success, and
 * `{ ok: false, error: { code, message } }` for every refusal, always JSON except a screenshot.
 */
import type { AgentResponse } from './types.ts';

/** A JSON answer with `status`. */
export const json = (status: number, value: unknown): AgentResponse => ({
  status,
  contentType: 'application/json; charset=utf-8',
  body: JSON.stringify(value),
});

/** A 200 answer: `{ ok: true, ...fields }`. */
export const ok = (fields: object = {}): AgentResponse => json(200, { ok: true, ...fields });

/** A refusal: `{ ok: false, error: { code, message, ...extra } }`. */
export const fail = (
  status: number,
  code: string,
  message: string,
  extra: object = {},
): AgentResponse => json(status, { ok: false, error: { code, message, ...extra } });

/** 400 `bad-request`: the body or query is not what the route takes. */
export const badRequest = (message: string): AgentResponse => fail(400, 'bad-request', message);

/** A PNG answer with extra headers. */
export const png = (
  bytes: Uint8Array,
  headers: Readonly<Record<string, string>>,
): AgentResponse => ({
  status: 200,
  contentType: 'image/png',
  body: bytes,
  headers,
});

/** The message of anything thrown. */
export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** How `CdpSession` words a protocol call the page did not answer in time, and how `cdpFail` knows one. */
export const CDP_NO_ANSWER = 'did not answer within';

/**
 * The refusal for a failed protocol call: 400 for a selector the page cannot parse, 503 when the
 * debugger could not attach (another client holds it), 504 when the page did not answer in time (`CdpSession.send`),
 * otherwise `status` (502 unless the caller
 * sent the protocol call itself, then 422).
 */
export const cdpFail = (error: unknown, status = 502): AgentResponse => {
  const message = messageOf(error);
  if (message.includes(CDP_NO_ANSWER)) return fail(504, 'timeout', message);
  if (/valid selector|SyntaxError/i.test(message)) return fail(400, 'bad-selector', message);
  if (/attach/i.test(message)) return fail(503, 'cdp-unavailable', message);
  return fail(status, 'cdp-error', message);
};
