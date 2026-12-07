import { createServer } from 'node:http';

import { makeSampleImage } from '../../files/sample-images.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Answers `status` with `body` as JSON. */
export const sendJson = (response: ServerResponse, status: number, body: unknown): void => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

/** The JSON body of a request; `{}` when it has none. */
export const readBody = async (request: IncomingMessage): Promise<Record<string, unknown>> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? {} : (JSON.parse(text) as Record<string, unknown>);
};

/** The text fields of a multipart request, and its files (the field, the name and the size of each). */
export interface ReadForm {
  readonly fields: Record<string, string>;
  readonly files: readonly {
    readonly field: string;
    readonly name: string;
    readonly size: number;
  }[];
}

/** The blank line that ends a part's headers. */
const HEADERS_END = Buffer.from('\r\n\r\n');

/** The parts of a multipart body: what lies between one boundary and the next, without the line breaks around it. */
const partsOf = (body: Buffer, marker: Buffer): Buffer[] => {
  const parts: Buffer[] = [];
  for (let at = body.indexOf(marker); at >= 0;) {
    const start = at + marker.length;
    const next = body.indexOf(marker, start);
    if (next < 0 || body.subarray(start, start + 2).toString() === '--') {
      break;
    }
    parts.push(body.subarray(start + 2, next - 2));
    at = next;
  }
  return parts;
};

/** The multipart body of a request, read whole: each part's headers name the field and, for a file, the file. */
export const readForm = async (request: IncomingMessage): Promise<ReadForm> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  const named = /boundary=(?:"([^"]+)"|([^;]+))/.exec(request.headers['content-type'] ?? '');
  const marker = Buffer.from(`--${named?.[1] ?? named?.[2] ?? ''}`);
  const fields: Record<string, string> = {};
  const files: { field: string; name: string; size: number }[] = [];
  for (const part of partsOf(Buffer.concat(chunks), marker)) {
    const split = part.indexOf(HEADERS_END);
    const head = part.subarray(0, split).toString('utf8');
    const content = part.subarray(split + HEADERS_END.length);
    const field = /[; ]name="([^"]*)"/.exec(head)?.[1] ?? '';
    const filename = /filename="([^"]*)"/.exec(head)?.[1];
    if (filename === undefined) {
      fields[field] = content.toString('utf8');
    } else {
      files.push({ field, name: filename, size: content.length });
    }
  }
  return { fields, files };
};

/** What a fake's log keeps of a request: the method, the path and the `Authorization` header (none for a picture, which takes no key). */
export interface LoggedRequest {
  readonly method: string;
  readonly path: string;
  readonly authorization: string | undefined;
}

/** A request as a fake reads it: its address, method and key header, whether it asks for a picture, and its log line. */
export interface FakeCall {
  readonly url: URL;
  readonly method: string;
  readonly isFile: boolean;
  readonly authorization: string | undefined;
  readonly logged: LoggedRequest;
}

/** Reads a request for a fake's router: a picture lives under `/files/`. */
export const callOf = (request: IncomingMessage): FakeCall => {
  const url = new URL(request.url ?? '/', 'http://fake');
  const method = request.method ?? 'GET';
  const isFile = url.pathname.startsWith('/files/');
  const { authorization } = request.headers;
  return {
    url,
    method,
    isFile,
    authorization,
    logged: { method, path: url.pathname, authorization: isFile ? undefined : authorization },
  };
};

/** A logged request with the names of the headers whose value holds a key. */
export interface KeyedRequest extends LoggedRequest {
  readonly keyedHeaders: readonly string[];
}

/** What a fake provider keeps while it runs: its logs, the held and awaited calls, its picture and its address. */
export interface FakeBook<Call, Logged> {
  readonly requests: Logged[];
  readonly calls: Call[];
  readonly arrivals: (() => void)[];
  readonly picture: Buffer;
  base: string;
  released: boolean;
  readonly waiting: (() => void)[];
}

/** A fresh book with the sample picture the fake serves. */
export const newFakeBook = async <Call, Logged>(): Promise<FakeBook<Call, Logged>> => ({
  requests: [],
  calls: [],
  arrivals: [],
  picture: await makeSampleImage({ format: 'png', width: 64, height: 48 }),
  base: '',
  released: false,
  waiting: [],
});

/** A fresh book of a keyed fake: the options it was started with and the keys it accepts (`options.keys`, else `defaultKey`). */
export const newKeyedBook = async <
  Call,
  Logged,
  Options extends { readonly keys?: readonly string[] },
>(
  options: Options,
  defaultKey: string,
): Promise<
  FakeBook<Call, Logged> & { readonly options: Options; readonly keys: readonly string[] }
> => ({
  ...(await newFakeBook<Call, Logged>()),
  options,
  keys: options.keys ?? [defaultKey],
});

/** The names of a request's headers whose value holds a key (`isKey` tells). */
const keyedHeadersOf = (request: IncomingMessage, isKey: (value: string) => boolean): string[] =>
  Object.entries(request.headers).flatMap(([name, value]) => (isKey(String(value)) ? [name] : []));

/**
 * Reads a request and logs it with the names of the headers whose value holds a key (`isKey` tells): a test proves a key rides in
 * `authorization` alone.
 */
export const logRequest = (
  book: FakeBook<unknown, KeyedRequest>,
  request: IncomingMessage,
  isKey: (value: string) => boolean,
): FakeCall => {
  const call = callOf(request);
  book.requests.push({ ...call.logged, keyedHeaders: keyedHeadersOf(request, isKey) });
  return call;
};

/** A request a keyed fake logs: what a test asserts a client did (and never did). */
export interface KeyedCallRequest extends LoggedRequest {
  /** The key the request carried in the service's own header; none when absent. */
  readonly key: string | undefined;
  /** The query string of the address: a key never rides in it. */
  readonly query: string;
  /** The names of the headers whose value holds a key: the key rides in the service's own header alone. */
  readonly keyedHeaders: readonly string[];
}

/** What a keyed fake keeps that its door reads and writes: the keys it accepts and its log. */
export interface KeyedBook {
  readonly keys: readonly string[];
  readonly requests: KeyedCallRequest[];
}

/** The front door of a fake whose service takes its key in a header of its own (not `authorization`). */
export interface KeyedDoor {
  /** The header the key rides in (`x-key`, `x-goog-api-key`). */
  readonly header: string;
  /** Answers a call that needs no key (a file the fake serves); `false` hands it on to the key's check. */
  readonly open?: (call: FakeCall) => boolean;
  /** Answers a call made with one of the fake's keys. */
  readonly keyed: (call: FakeCall) => Promise<void>;
  /** Answers a call made without one. */
  readonly refuse: () => void;
}

/**
 * Takes a request through a keyed fake's front door: logs it in `book` with the key it sent, its query and the headers that hold a key
 * (a test proves the key rides in its header alone), then hands it to `open`, `keyed` or `refuse`.
 */
export const throughKeyedDoor = async (
  request: IncomingMessage,
  book: KeyedBook,
  door: KeyedDoor,
): Promise<void> => {
  const call = callOf(request);
  const sent = request.headers[door.header];
  const key = typeof sent === 'string' ? sent : undefined;
  book.requests.push({
    ...call.logged,
    key,
    query: call.url.search,
    keyedHeaders: keyedHeadersOf(request, (value) => book.keys.some((one) => value.includes(one))),
  });
  if (door.open?.(call) === true) return;
  if (key !== undefined && book.keys.includes(key)) {
    await door.keyed(call);
  } else {
    door.refuse();
  }
};

/**
 * A keyed fake's router for a service whose key rides in the header `header`: each of `door`'s answers is given the fake's book (and the
 * response), so the router is a table of three answers and nothing is written twice.
 */
export const keyedRoute =
  <Book extends KeyedBook>(
    header: string,
    door: {
      /** Answers a call that needs no key (a file the fake serves); `false` hands it on to the key's check. */
      readonly open: (book: Book, call: FakeCall, response: ServerResponse) => boolean;
      /** Answers a call made with one of the fake's keys. */
      readonly keyed: (
        book: Book,
        call: FakeCall,
        request: IncomingMessage,
        response: ServerResponse,
      ) => Promise<void>;
      /** Answers a call made without one. */
      readonly refuse: (book: Book, response: ServerResponse) => void;
    },
  ) =>
  (book: Book, request: IncomingMessage, response: ServerResponse): Promise<void> =>
    throughKeyedDoor(request, book, {
      header,
      open: (call) => door.open(book, call, response),
      keyed: (call) => door.keyed(book, call, request, response),
      refuse: () => {
        door.refuse(book, response);
      },
    });

/**
 * The turn of a call that draws: logs the call, tells the waiter the call arrived, takes the call's behaviour (`ok` by default),
 * holds while it is `hold` and not released. Resolves `undefined` after destroying the socket of a `drop`.
 */
export const awaitTurn = async <Call, B extends { readonly kind: string }>(
  book: FakeBook<Call, unknown>,
  request: IncomingMessage,
  logged: Call,
  behave: ((callNumber: number) => B) | undefined,
): Promise<
  { readonly number: number; readonly behavior: B | { readonly kind: 'ok' } } | undefined
> => {
  const number = book.calls.push(logged);
  book.arrivals[number - 1]?.();
  const behavior = behave?.(number) ?? { kind: 'ok' as const };
  if (behavior.kind === 'hold' && !book.released) {
    await new Promise<void>((resolve) => book.waiting.push(resolve));
  }
  if (behavior.kind === 'drop') {
    request.socket.destroy();
    return undefined;
  }
  return { number, behavior };
};

/** Answers a request for a picture (under `/files/`, which takes no key) with the book's picture; false when the request is not one. */
export const serveFile = (
  book: FakeBook<unknown, unknown>,
  call: FakeCall,
  response: ServerResponse,
): boolean => {
  if (call.isFile) {
    response.writeHead(200, { 'content-type': 'image/png' });
    response.end(book.picture);
  }
  return call.isFile;
};

/**
 * The front door of a fake whose service takes its key as `Authorization: Bearer`: logs the request with the names of the headers that
 * hold a key, serves a picture (which takes no key), and answers a request with no key the fake holds by `refuse`. Gives the call that
 * went in, or `undefined` once the door has answered.
 */
export const throughBearerDoor = (
  request: IncomingMessage,
  response: ServerResponse,
  book: FakeBook<unknown, KeyedRequest> & {
    readonly keys: readonly string[];
    /** The word written before the key (`Bearer` when absent). */
    readonly scheme?: string;
  },
  refuse: () => void,
): FakeCall | undefined => {
  const call = logRequest(book, request, (value) => book.keys.some((key) => value.includes(key)));
  if (serveFile(book, call, response)) {
    return undefined;
  }
  if (!book.keys.some((key) => call.authorization === `${book.scheme ?? 'Bearer'} ${key}`)) {
    refuse();
    return undefined;
  }
  return call;
};

/**
 * A bearer-key fake's router: takes each request through `throughBearerDoor`, a call without a key the fake holds refused by the fake's
 * own `failure` with 401, and hands the call that went in to `answer`.
 */
export const bearerRoute =
  <
    Book extends FakeBook<unknown, KeyedRequest> & {
      readonly keys: readonly string[];
      readonly scheme?: string;
    },
  >(
    failure: (response: ServerResponse, status: number) => void,
    answer: (
      book: Book,
      call: FakeCall,
      request: IncomingMessage,
      response: ServerResponse,
    ) => Promise<void>,
  ) =>
  async (book: Book, request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const call = throughBearerDoor(request, response, book, () => {
      failure(response, 401);
    });
    if (call !== undefined) {
      await answer(book, call, request, response);
    }
  };

/**
 * The turn of a call that draws, as `awaitTurn` takes it, with a `status` behaviour answered by the fake's own `failure`. Gives the
 * call's number and its behaviour, or `undefined` once the call is dropped or answered with that status.
 */
export const awaitDrawTurn = async <Call, B extends { readonly kind: string }>(
  book: FakeBook<Call, unknown>,
  door: {
    readonly request: IncomingMessage;
    readonly response: ServerResponse;
    readonly failure: (response: ServerResponse, status: number) => void;
  },
  logged: Call,
  behave: ((callNumber: number) => B) | undefined,
): Promise<
  | {
      readonly number: number;
      readonly behavior: Exclude<B | { readonly kind: 'ok' }, { kind: 'status' }>;
    }
  | undefined
> => {
  const turn = await awaitTurn(book, door.request, logged, behave);
  if (turn === undefined) {
    return undefined;
  }
  if (turn.behavior.kind === 'status') {
    door.failure(door.response, (turn.behavior as unknown as { readonly status: number }).status);
    return undefined;
  }
  return turn as {
    readonly number: number;
    readonly behavior: Exclude<B | { readonly kind: 'ok' }, { kind: 'status' }>;
  };
};

/** The handle every fake gives a test: its logs, a wait for the n-th call, the release of held calls and the close. */
export const bookHandle = <Call, Logged>(
  book: FakeBook<Call, Logged>,
  listening: ListeningFake,
): {
  readonly requests: Logged[];
  readonly calls: Call[];
  called(n: number): Promise<void>;
  release(): void;
  close(): Promise<void>;
} => ({
  requests: book.requests,
  calls: book.calls,
  called: (n) =>
    book.calls.length >= n
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          book.arrivals[n - 1] = resolve;
        }),
  release: () => {
    book.released = true;
    book.waiting.splice(0).forEach((resolve) => {
      resolve();
    });
  },
  close: () => {
    book.waiting.splice(0).forEach((open) => {
      open();
    });
    return listening.close();
  },
});

/**
 * Serves a fake's book on a port of its own (`listenFake`): the book learns its address, and the handle every fake gives a test comes
 * back (its logs, the wait for a call, the release of held calls, the close).
 */
export const serveFake = async <Book extends FakeBook<unknown, unknown>>(
  book: Book,
  route: (book: Book, request: IncomingMessage, response: ServerResponse) => Promise<void>,
): Promise<ReturnType<typeof bookHandle<Book['calls'][number], Book['requests'][number]>>> => {
  const listening = await listenFake((request, response) => route(book, request, response));
  book.base = listening.base;
  return bookHandle(book, listening);
};

/** A fake server listening on a port of its own. */
export interface ListeningFake {
  /** `http://127.0.0.1:<port>`. */
  readonly base: string;
  /** Closes every connection and the server. */
  readonly close: () => Promise<void>;
}

/**
 * Starts a fake provider's server on port 0 of the loopback: `route` answers each request, and one that throws (a malformed request of a
 * test) cuts the connection, which the client under test sees as no answer.
 */
export const listenFake = async (
  route: (request: IncomingMessage, response: ServerResponse) => Promise<void>,
): Promise<ListeningFake> => {
  const server = createServer((request, response) => {
    route(request, response).catch(() => {
      response.destroy();
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    base: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
};
