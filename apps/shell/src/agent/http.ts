/**
 * The agent API's `node:http` transport. Everything that can
 * be judged before a route runs is judged here, in this order: the Host header (127.0.0.1 or
 * localhost with the bound port, against DNS rebinding), an `Origin` header (a browser page sent
 * it: refused, and no CORS header is ever written), the token (every route but `GET /health`),
 * the body (1 MiB cap, JSON). Routes, tiers and the lease are `routes.ts`. Binds 127.0.0.1 only.
 */
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';

import { fail, json } from './respond.ts';
import { fieldOf, textOf } from './values.ts';

import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AgentRequest, AgentResponse } from './types.ts';

/** The loopback address; the server never binds anything else. */
const LOOPBACK = '127.0.0.1';
/** The largest request body. */
export const MAX_BODY_BYTES = 1024 * 1024;
/** How much of a refused body is read and dropped before the connection is cut. */
const MAX_DISCARD_BYTES = 32 * 1024 * 1024;
/** The token header every route but `GET /health` carries. */
const TOKEN_HEADER = 'x-onart-agent-token';
/** The owner token header (reload and quit on the user's window). */
const OWNER_HEADER = 'x-onart-agent-owner';
/** The caller name header (the lease and the activity strip). */
const CALLER_HEADER = 'x-onart-agent';

/** One answer of status 400 or more, as the transport reports it (never the token, a header or a body). */
export interface Refusal {
  readonly method: string;
  /** The path without the query. */
  readonly path: string;
  readonly status: number;
  /** The `error.code` of the answer, `undefined` when the body had none. */
  readonly code: string | undefined;
  /** The `x-onart-agent` caller name, `undefined` when absent. */
  readonly caller: string | undefined;
}

/** What the transport is given. */
export interface HttpOptions {
  /** The token every request must carry (except where `isPublic` says). */
  readonly token: string;
  /** The owner token; absent = nobody has one. */
  readonly ownerToken?: string | undefined;
  /** Whether a method and path need no token. */
  readonly isPublic: (method: string, path: string) => boolean;
  /** The routes. */
  readonly dispatch: (req: AgentRequest) => Promise<AgentResponse>;
  /** Told about every answer with status 400 or more (the shell writes it to its log). */
  readonly onRefusal?: (refusal: Refusal) => void;
}

/** A running transport. */
export interface AgentHttp {
  /** Listens on 127.0.0.1:`port` (0 = any); answers the port. */
  listen(port: number): Promise<number>;
  /** Stops listening and drops open connections (long polls included). */
  close(): Promise<void>;
  /** Epoch milliseconds of the last authorized request, `GET /health` not counted; 0 before any. */
  lastRequestAt(): number;
}

/** Compares two secrets in constant time (hashing first, so lengths do not leak). */
export const sameSecret = (given: string | undefined, expected: string | undefined): boolean => {
  if (given === undefined || expected === undefined) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
};

const headerOf = (req: IncomingMessage, name: string): string | undefined => {
  const value = req.headers[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
};

/** Whether `host` is 127.0.0.1 or localhost with exactly the bound port. */
const hostAllowed = (host: string | undefined, port: number): boolean =>
  host === `127.0.0.1:${String(port)}` || host === `localhost:${String(port)}`;

type Body = { readonly kind: 'ok'; readonly text: string } | { readonly kind: 'too-large' };

/**
 * Reads the body up to the cap. Past the cap (or a `content-length` past it) the rest is read to its
 * end and thrown away, and only then is it `too-large`: a 413 sent (with its `connection: close`)
 * while the client is still sending resets the socket before the client reads the answer, which a
 * loaded machine showed. A sender that never stops is cut at {@link MAX_DISCARD_BYTES}.
 */
const readBody = (req: IncomingMessage, res: ServerResponse): Promise<Body> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = Number(req.headers['content-length'] ?? 0) > MAX_BODY_BYTES;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_DISCARD_BYTES) req.destroy();
      over ||= size > MAX_BODY_BYTES;
      if (over) chunks.length = 0;
      else chunks.push(chunk);
    });
    req.on('end', () => {
      resolve(
        over ? { kind: 'too-large' } : { kind: 'ok', text: Buffer.concat(chunks).toString('utf8') },
      );
    });
    req.on('error', () => {
      resolve({ kind: 'ok', text: '' });
    });
    res.on('close', () => {
      resolve({ kind: 'ok', text: '' });
    });
  });

const write = (res: ServerResponse, response: AgentResponse, closeAfter = false): void => {
  const body =
    typeof response.body === 'string' ? Buffer.from(response.body, 'utf8') : response.body;
  res.writeHead(response.status, {
    'content-type': response.contentType,
    'content-length': body.byteLength,
    'cache-control': 'no-store',
    ...(closeAfter ? { connection: 'close' } : {}),
    ...response.headers,
  });
  res.end(body);
};

/** Parses a JSON body; `null` for text that is not JSON, undefined for no text. */
const parseJson = (text: string): { readonly value: unknown } | undefined => {
  if (text.trim() === '') return { value: undefined };
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return undefined;
  }
};

/** The parsed JSON of a text; undefined for text that is not JSON. */
const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The `error.code` in a JSON answer body, or undefined. */
const codeOf = (response: AgentResponse): string | undefined => {
  const code = fieldOf(fieldOf(jsonOf(textOf(response.body)), 'error'), 'code');
  return typeof code === 'string' ? code : undefined;
};

/** The method and path of a request. */
interface Target {
  readonly url: URL;
  readonly method: string;
}

/** What the gate lets through: the parsed target, or the refusal to write. */
type Gate = Target | { readonly refusal: AgentResponse };

/** Host first, then Origin: neither needs a token to be wrong. */
const originRefusal = (req: IncomingMessage, port: number): AgentResponse | undefined => {
  if (!hostAllowed(req.headers.host, port)) {
    return fail(403, 'host', 'the Host header must be 127.0.0.1 or localhost with the API port');
  }
  if (req.headers.origin !== undefined) {
    return fail(403, 'origin', 'requests from a web page are refused');
  }
  return undefined;
};

const parseTarget = (req: IncomingMessage): Target | undefined => {
  try {
    return { url: new URL(req.url ?? '/', `http://${LOOPBACK}`), method: req.method ?? 'GET' };
  } catch {
    return undefined;
  }
};

const tokenOk = (req: IncomingMessage, target: Target, options: HttpOptions): boolean =>
  options.isPublic(target.method, target.url.pathname) ||
  sameSecret(headerOf(req, TOKEN_HEADER), options.token);

/** Host, Origin and token, in that order, before any body is read. */
const gate = (req: IncomingMessage, port: number, options: HttpOptions): Gate => {
  const early = originRefusal(req, port);
  if (early !== undefined) return { refusal: early };
  const target = parseTarget(req);
  if (target === undefined) {
    return { refusal: fail(400, 'bad-request', 'the request target is not a path') };
  }
  return tokenOk(req, target, options)
    ? target
    : { refusal: fail(401, 'token', `send the token in the ${TOKEN_HEADER} header`) };
};

/** What `onRefusal` is told about an answer of `req`. */
const refusalOf = (req: IncomingMessage, response: AgentResponse): Refusal => ({
  method: req.method ?? 'GET',
  path: parseTarget(req)?.url.pathname ?? '?',
  status: response.status,
  code: codeOf(response),
  caller: headerOf(req, CALLER_HEADER),
});

/** Writes the answer and, when it is a refusal or an error, tells `options.onRefusal`. */
const send = (
  options: HttpOptions,
  { req, res }: { readonly req: IncomingMessage; readonly res: ServerResponse },
  response: AgentResponse,
  closeAfter = false,
): void => {
  write(res, response, closeAfter);
  if (response.status >= 400) options.onRefusal?.(refusalOf(req, response));
};

/** The transport over `options`. */
export const createAgentHttp = (options: HttpOptions): AgentHttp => {
  let bound = 0;
  let lastAt = 0;

  // The public /health (the fleet scan reads it) is not activity: it must not keep an idle instance alive.
  const touch = (target: Target): void => {
    if (!options.isPublic(target.method, target.url.pathname)) lastAt = Date.now();
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const passed = gate(req, bound, options);
    if ('refusal' in passed) {
      send(options, { req, res }, passed.refusal);
      return;
    }
    touch(passed);
    const body = await readBody(req, res);
    if (body.kind === 'too-large') {
      const message = `the body is larger than ${String(MAX_BODY_BYTES)} bytes`;
      send(options, { req, res }, fail(413, 'too-large', message), true);
      return;
    }
    const parsed = parseJson(body.text);
    if (parsed === undefined) {
      send(options, { req, res }, fail(400, 'bad-request', 'the body is not valid JSON'));
      return;
    }
    send(
      options,
      { req, res },
      await options.dispatch({
        method: passed.method,
        path: passed.url.pathname,
        query: passed.url.searchParams,
        body: parsed.value,
        caller: headerOf(req, CALLER_HEADER),
        owner: sameSecret(headerOf(req, OWNER_HEADER), options.ownerToken),
      }),
    );
  };

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (!res.headersSent) {
        send(
          options,
          { req, res },
          json(500, { ok: false, error: { code: 'internal', message: String(error) } }),
        );
      } else {
        res.destroy();
      }
    });
  });

  return {
    listen: (port) =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, LOOPBACK, () => {
          server.off('error', reject);
          const address = server.address();
          bound = typeof address === 'object' && address !== null ? address.port : port;
          resolve(bound);
        });
      }),
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
    lastRequestAt: () => lastAt,
  };
};
