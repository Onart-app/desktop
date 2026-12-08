import { createServer } from 'node:http';

import type { ServerResponse } from 'node:http';

/** One request the fake OpenAI server got. */
export interface FakeOpenAiRequest {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly body: unknown;
}

/** A fake OpenAI-compatible server on a free port (tests only). */
export interface FakeOpenAi {
  /** `http://127.0.0.1:<port>/v1`. */
  readonly baseUrl: string;
  /** Every request, in order. */
  readonly requests: FakeOpenAiRequest[];
  /** What `/chat/completions` answers as the message text; change it between calls. */
  answer: string;
  /** The ids `/models` lists. */
  models: string[];
  /** When set, every `/v1` call without `Authorization: Bearer <takes>` is answered 401 in OpenAI's error shape (a server that takes one key). */
  takes?: string | undefined;
  /** When set, `GET /props` (llama.cpp's report) answers these as its `default_generation_settings`; else it is a 404. */
  props?: Record<string, number> | undefined;
  /** When set, `/chat/completions` answers this status with this message in OpenAI's error shape (llama-server without a projector). */
  failChat?: { status: number; message: string } | undefined;
  /** When true, `/chat/completions` keeps the request open until `releaseChats()` (a call the user takes off the queue). */
  holdChat: boolean;
  /** How many held chat requests the client dropped before they were answered. */
  abortedChats: number;
  /** Answers every held chat request now. */
  releaseChats(): void;
  close(): Promise<void>;
}

/**
 * Answers a `/chat/completions` request: with the failure `failChat` names, else at once with the single `stop` choice, or, while
 * `holdChat` is set, when `releaseChats()` runs; a client that drops the request first is counted in `abortedChats`.
 */
const replyChat = (
  fake: FakeOpenAi,
  held: Set<() => void>,
  response: ServerResponse,
  send: (status: number, body: unknown) => void,
): void => {
  if (fake.failChat !== undefined) {
    send(fake.failChat.status, { error: { message: fake.failChat.message } });
    return;
  }
  const answer = (): void => {
    send(200, {
      choices: [
        { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: fake.answer } },
      ],
    });
  };
  if (!fake.holdChat) {
    answer();
    return;
  }
  const release = (): void => {
    held.delete(release);
    answer();
  };
  held.add(release);
  response.on('close', () => {
    if (held.delete(release)) {
      fake.abortedChats += 1;
    }
  });
};

/** Whether a server that takes one key (`takes`) refuses the call at `url` with `authorization`. */
const refusesKey = (fake: FakeOpenAi, url: string, authorization: string | undefined): boolean =>
  fake.takes !== undefined && url.startsWith('/v1/') && authorization !== `Bearer ${fake.takes}`;

/**
 * Starts a server that speaks the two OpenAI endpoints the studio uses: `GET /v1/models` and
 * `POST /v1/chat/completions` (always a single `stop` choice holding `answer`); any other path
 * is a 404 in OpenAI's error shape.
 */
export const startFakeOpenAi = async (
  init: { answer?: string; models?: string[]; takes?: string } = {},
): Promise<FakeOpenAi> => {
  const fake: FakeOpenAi = {
    baseUrl: '',
    requests: [],
    answer: init.answer ?? '',
    models: init.models ?? [],
    takes: init.takes,
    holdChat: false,
    abortedChats: 0,
    releaseChats: () => undefined,
    close: () => Promise.resolve(),
  };
  const held = new Set<() => void>();
  fake.releaseChats = () => {
    for (const release of [...held]) {
      release();
    }
  };
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const url = request.url ?? '';
      fake.requests.push({
        method: request.method ?? '',
        url,
        authorization: request.headers.authorization,
        body: text === '' ? undefined : (JSON.parse(text) as unknown),
      });
      const send = (status: number, body: unknown): void => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(body));
      };
      if (refusesKey(fake, url, request.headers.authorization)) {
        send(401, { error: { message: 'Incorrect API key provided' } });
      } else if (request.method === 'GET' && url === '/v1/models') {
        send(200, { object: 'list', data: fake.models.map((id) => ({ id, object: 'model' })) });
      } else if (request.method === 'GET' && url === '/props' && fake.props !== undefined) {
        send(200, { default_generation_settings: fake.props });
      } else if (request.method === 'POST' && url === '/v1/chat/completions') {
        replyChat(fake, held, response, send);
      } else {
        send(404, { error: { message: `no route ${url}` } });
      }
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return Object.assign(fake, {
    baseUrl: `http://127.0.0.1:${String(port)}/v1`,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  });
};
