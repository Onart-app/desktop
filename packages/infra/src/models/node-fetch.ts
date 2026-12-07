import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';

import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';

/**
 * How far ahead the socket may read while the downloader writes. Node's `fetch` (undici) hands its body out one chunk per
 * pull and holds the socket in between; over a far CDN (Hugging Face's US edge, seen from the user's PC) that held a model
 * download to about 3 MB/s where node:https on the same file gave about 55 MB/s.
 */
const READ_AHEAD_BYTES = 16 * 1024 * 1024;

/**
 * How long a download's socket may stay silent, from the first connect to the last body byte, before the request is torn
 * down. A flow a router dropped or a PC that slept gives a receive-only socket no error, so without this a read never
 * settles and every download behind it waits; with it the failure is a network drop and the `.part` resumes.
 */
const DOWNLOAD_IDLE_MS = 120_000;

/** Redirects followed before the request fails, as a browser does. */
const MAX_REDIRECTS = 10;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** Answers a `Response` may not carry a body with. */
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

/** What `fetch` takes as its first argument. */
type FetchInput = Parameters<typeof fetch>[0];

/**
 * One GET over node:http or node:https; resolves with the answer's head while its body still flows. A socket silent for
 * `idleMs` (head or body) destroys the request, which errors the head's promise or breaks the body's stream.
 */
const send = (
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal | undefined,
  idleMs: number,
): Promise<IncomingMessage> =>
  new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(
      url,
      { method: 'GET', headers, ...(signal === undefined ? {} : { signal }) },
      resolve,
    );
    request.on('error', reject);
    request.setTimeout(idleMs, () => {
      request.destroy(new Error(`The connection stalled for ${String(idleMs / 1000)} s`));
    });
    request.end();
  });

/** The answer's headers for a `Response` (a repeated header is joined with «, », as `fetch` does). */
const headersOf = (incoming: IncomingHttpHeaders): Headers => {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming)) {
    if (value !== undefined) {
      headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
  }
  return headers;
};

/** The request's URL, whatever `fetch` was given. */
const urlOf = (input: FetchInput): URL =>
  new URL(input instanceof Request ? input.url : String(input));

/** Only the downloader's shape of request: a plain GET with no body. */
const checkPlainGet = (init: RequestInit): void => {
  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'GET' || init.body !== undefined || init.redirect === 'error') {
    throw new TypeError('nodeFetch takes a plain GET only');
  }
};

/** The redirect's next URL, or undefined when the answer is not one to follow. */
const nextHop = (answer: IncomingMessage, current: URL, init: RequestInit): URL | undefined => {
  const { location } = answer.headers;
  if (!REDIRECT_STATUSES.has(answer.statusCode ?? 0) || location === undefined) {
    return undefined;
  }
  return init.redirect === 'manual' ? undefined : new URL(location, current);
};

/** `response.url` and `response.redirected` as `fetch` sets them: where the answer came from, and whether a redirect led there (a `Response` made by hand has neither). */
const withUrl = (response: Response, url: URL, redirected: boolean): Response =>
  Object.defineProperties(response, {
    url: { value: url.href },
    redirected: { value: redirected },
  });

/** The answer as a `Response` whose body reads ahead into a {@link READ_AHEAD_BYTES} queue. */
const toResponse = (answer: IncomingMessage, url: URL, redirected: boolean): Response => {
  const status = answer.statusCode ?? 0;
  const headers = headersOf(answer.headers);
  if (NULL_BODY_STATUSES.has(status)) {
    answer.resume();
    return withUrl(new Response(null, { status, headers }), url, redirected);
  }
  const body = Readable.toWeb(answer, {
    strategy: { highWaterMark: READ_AHEAD_BYTES, size: (chunk: Uint8Array) => chunk.byteLength },
  }) as ReadableStream<Uint8Array>;
  return withUrl(
    new Response(body, { status, statusText: answer.statusMessage ?? '', headers }),
    url,
    redirected,
  );
};

/**
 * A `fetch` for what the model downloader asks: a GET with headers, redirects followed with the same headers (never an `Authorization` or cookie to another origin)
 * (a `Range` must reach the CDN), an abort signal. It runs over node:http(s) and reads the body ahead into a 16 MiB queue,
 * so a far server keeps the line full. Other methods, a body or `redirect: 'error'` are not its job: it refuses them. A
 * connection silent for `idleMs` fails the request (a head) or the body (a read), so a download retries instead of hanging.
 */
export const makeNodeFetch =
  (idleMs: number) =>
  async (input: FetchInput, init: RequestInit = {}): Promise<Response> => {
    checkPlainGet(init);
    const signal = init.signal ?? undefined;
    const headers = Object.fromEntries(new Headers(init.headers));
    let url = urlOf(input);
    for (let hops = 0; ; hops += 1) {
      const answer = await send(url, headers, signal, idleMs);
      const next = nextHop(answer, url, init);
      if (next === undefined) {
        return toResponse(answer, url, hops > 0);
      }
      answer.resume(); // nothing to read in a redirect: let its socket go
      if (hops >= MAX_REDIRECTS) {
        throw new TypeError(
          `Too many redirects (${String(MAX_REDIRECTS)}) for ${urlOf(input).href}`,
        );
      }
      if (next.origin !== url.origin) {
        // a key or cookie meant for one host never follows a redirect to another, as `fetch` does
        delete headers.authorization;
        delete headers.cookie;
      }
      url = next;
    }
  };

/** The downloader's `fetch`: {@link makeNodeFetch} with the {@link DOWNLOAD_IDLE_MS} idle limit. */
export const nodeFetch = makeNodeFetch(DOWNLOAD_IDLE_MS);
