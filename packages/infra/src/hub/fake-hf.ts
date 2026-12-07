import { once } from 'node:events';
import { createServer } from 'node:http';

import { AppError } from '@onart/contracts';
import { afterEach } from 'vitest';

import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A request the fake server saw. */
export interface Seen {
  url: string;
  headers: IncomingMessage['headers'];
}

/** Answers one request; `seen` is every request so far, this one last. */
export type Handler = (request: IncomingMessage, response: ServerResponse, seen: Seen[]) => void;

const servers: Server[] = [];

/** A fake Hugging Face on a free port; `handler` answers every request. */
export const serve = async (handler: Handler): Promise<{ baseUrl: string; seen: Seen[] }> => {
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    seen.push({ url: request.url ?? '', headers: request.headers });
    handler(request, response, seen);
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${String(port)}`, seen };
};

/** Closes every fake server started so far (the next connection is refused). */
export const stopServers = async (): Promise<void> => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  }
};

afterEach(stopServers);

/** Answers `status` with a JSON body. */
export const json = (
  response: ServerResponse,
  status: number,
  body: unknown,
  headers = {},
): void => {
  response.writeHead(status, { 'content-type': 'application/json', ...headers });
  response.end(JSON.stringify(body));
};

/** The `AppError` a call rejects with; fails the test when it does not reject. */
export const failureOf = async (work: Promise<unknown>): Promise<AppError> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the call to fail');
};

export const SHA = 'a'.repeat(40);
export const BASE = 'Qwen/Qwen-Image-2.1';
export const HASH = 'B'.repeat(64);
