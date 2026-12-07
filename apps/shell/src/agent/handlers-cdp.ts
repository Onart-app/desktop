/**
 * The routes over the DevTools protocol: `POST /inspect` (a look route, the
 * lead's instance answers it), and the acting `POST /input`, `/viewport` and `/cdp`. A protocol
 * failure becomes a 4xx/5xx answer through `cdpFail`; nothing here throws to the transport.
 */
import { isRecord } from '@onart/contracts/light';

import { inspectNodes, MAX_INSPECT_NODES } from './cdp/inspect.ts';
import { parseInput, runInput, wasRefused } from './cdp/input.ts';
import { applyViewport, parseViewport } from './cdp/viewport.ts';
import { bodyObject, refused, requiredString, stringList } from './params.ts';
import { badRequest, cdpFail, fail, ok } from './respond.ts';

import type { InspectRequest } from './cdp/inspect.ts';
import type { Parsed } from './params.ts';
import type { Handler } from './runtime.ts';

const METHOD = /^[A-Z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*$/;

const propsOf = (value: unknown): Parsed<readonly string[]> => {
  if (value === undefined) return { value: [] };
  const names = stringList(value);
  return names === undefined ? { error: 'props must be a list of style names' } : { value: names };
};

const parseInspect = (body: unknown): Parsed<InspectRequest> => {
  const source = bodyObject(body);
  if (refused(source)) return source;
  const selector = requiredString(source.value, 'selector', 2000);
  if (refused(selector)) return selector;
  const props = propsOf(source.value.props);
  if (refused(props)) return props;
  return {
    value: { selector: selector.value, props: props.value, all: source.value.all === true },
  };
};

/** `POST /inspect {selector, props?, all?}`: box model, computed styles, text and visibility. */
export const inspect: Handler = async (req, { rt }) => {
  const parsed = parseInspect(req.body);
  if (refused(parsed)) return badRequest(parsed.error);
  try {
    const nodes = await inspectNodes(rt.cdp, parsed.value);
    if (nodes.length === 0)
      return fail(404, 'not-found', `nothing matches ${parsed.value.selector}`);
    return ok({
      selector: parsed.value.selector,
      count: nodes.length,
      limit: MAX_INSPECT_NODES,
      nodes,
    });
  } catch (error) {
    return cdpFail(error);
  }
};

/** `POST /input {action, ...}`: a trusted click, hover, tap, key chord, typing, wheel, drag, or a held drag (press, move, lift). */
export const input: Handler = async (req, { rt }) => {
  const action = parseInput(req.body);
  if (refused(action)) return badRequest(action.error);
  try {
    const result = await runInput(rt.cdp, action.value);
    return wasRefused(result)
      ? fail(result.status, result.code, result.message)
      : ok({ action: action.value.action, ...result });
  } catch (error) {
    return cdpFail(error);
  }
};

/** `POST /viewport {width, height} | {phone: true} | {reset: true}`: window size or emulation. */
export const viewport: Handler = async (req, { rt }) => {
  const request = parseViewport(req.body);
  if (refused(request)) return badRequest(request.error);
  try {
    const state = await applyViewport(
      { cdp: rt.cdp, window: rt.window, state: rt.viewport },
      request.value,
    );
    const { kind, width, height, deviceScaleFactor, phone } = state;
    return ok({ viewport: { kind, width, height, deviceScaleFactor, phone } });
  } catch (error) {
    return cdpFail(error);
  }
};

interface RawCall {
  readonly method: string;
  readonly params: Record<string, unknown> | undefined;
}

const methodOf = (source: Record<string, unknown>): Parsed<string> => {
  const method = requiredString(source, 'method', 100);
  if (refused(method)) return method;
  return METHOD.test(method.value) ? method : { error: 'method must look like Domain.method' };
};

const paramsOf = (value: unknown): Parsed<Record<string, unknown> | undefined> => {
  if (value === undefined) return { value: undefined };
  return isRecord(value) ? { value } : { error: 'params must be an object' };
};

const parseRaw = (body: unknown): Parsed<RawCall> => {
  const source = bodyObject(body);
  if (refused(source)) return source;
  const method = methodOf(source.value);
  if (refused(method)) return method;
  const params = paramsOf(source.value.params);
  return refused(params) ? params : { value: { method: method.value, params: params.value } };
};

/** `POST /cdp {method, params?}`: any protocol call the routes above miss; code execution, so the agent tier only. */
export const rawCdp: Handler = async (req, { rt }) => {
  const call = parseRaw(req.body);
  if (refused(call)) return badRequest(call.error);
  try {
    const result = await rt.cdp.send(call.value.method, call.value.params);
    return ok({ method: call.value.method, result });
  } catch (error) {
    return cdpFail(error, 422);
  }
};
