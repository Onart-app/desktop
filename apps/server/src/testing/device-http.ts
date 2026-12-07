import { request as httpRequest } from 'node:http';

import { CLIENT_HEADER, RPC_PREFIX } from '@onart/contracts';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';

import type { ApiContract } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

/** What {@link rawRequest} sends. */
export interface RawRequest {
  port: number;
  /** The loopback address to connect to: `127.0.0.1`, or `127.0.0.2` for the network listener's test seam (`lanHost`). */
  address?: string;
  method?: string;
  path: string;
  /** The `Host` header: another device's name, which the built-in fetch cannot send. */
  host: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  /** Answer as soon as the status and headers arrive and drop the connection: for the event stream, which never ends. */
  headOnly?: boolean;
}

/** An answer with every `Set-Cookie` kept (a `Headers` object folds the repeated ones). */
export interface RawResponse {
  status: number;
  headers: Headers;
  cookies: string[];
  text: string;
}

/**
 * One request to the studio on `127.0.0.1:<port>` with a hand-set `Host`, the way a request from another device looks to
 * the gate (the connection is loopback; the Host says it is not the PC). Never opens a non-loopback socket.
 */
export const rawRequest = (request: RawRequest): Promise<RawResponse> =>
  new Promise((resolve, reject) => {
    const outgoing = httpRequest(
      {
        host: request.address ?? '127.0.0.1',
        port: request.port,
        path: request.path,
        method: request.method ?? 'GET',
        headers: { [CLIENT_HEADER]: 'device-test', ...request.headers, host: request.host },
      },
      (incoming) => {
        const chunks: Buffer[] = [];
        if (request.headOnly === true) {
          incoming.destroy();
          resolve({
            status: incoming.statusCode ?? 0,
            headers: new Headers(),
            cookies: [],
            text: '',
          });
          return;
        }
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
        incoming.on('end', () => {
          const headers = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            for (const one of Array.isArray(value) ? value : [value]) {
              if (one !== undefined) {
                headers.append(name, one);
              }
            }
          }
          resolve({
            status: incoming.statusCode ?? 0,
            headers,
            cookies: incoming.headers['set-cookie'] ?? [],
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    outgoing.on('error', reject);
    outgoing.end(request.body);
  });

/** The `name=value` part of a `Set-Cookie` line: what a browser sends back. */
export const cookiePair = (setCookie: string): string => setCookie.split(';')[0] ?? '';

/**
 * A typed client whose requests reach the studio as another device: the loopback socket, `host` as the Host and `cookie`
 * (when given) as the Cookie header.
 */
export const deviceClient = (
  port: number,
  host: string,
  cookie?: string,
): ContractRouterClient<ApiContract> =>
  createORPCClient(
    new RPCLink({
      url: `http://${host}${RPC_PREFIX}`,
      headers: { [CLIENT_HEADER]: 'device-test' },
      fetch: async (request) => {
        const url = new URL(request.url);
        const body =
          request.method === 'GET' ? undefined : new Uint8Array(await request.arrayBuffer());
        const answer = await rawRequest({
          port,
          host,
          method: request.method,
          path: url.pathname + url.search,
          headers: {
            ...Object.fromEntries(request.headers.entries()),
            ...(cookie === undefined ? {} : { cookie }),
          },
          ...(body === undefined ? {} : { body }),
        });
        return new Response(answer.text, { status: answer.status, headers: answer.headers });
      },
    }),
  );

/**
 * An event stream opened as another device and kept open: how many bytes arrived and whether the studio ended it. `rawRequest`
 * waits for the end of an answer, which a stream never has, and `deviceClient` buffers likewise.
 */
export const openEventStream = (request: {
  port: number;
  host: string;
  cookie?: string;
  /** The loopback address to connect to, as in {@link RawRequest}. */
  address?: string;
}): { bytes: () => number; ended: () => boolean } => {
  const state = { bytes: 0, ended: false };
  const outgoing = httpRequest(
    {
      host: request.address ?? '127.0.0.1',
      port: request.port,
      path: `${RPC_PREFIX}/events`,
      method: 'POST',
      headers: {
        host: request.host,
        [CLIENT_HEADER]: 'device-test',
        'content-type': 'application/json',
        'last-event-id': '0',
        ...(request.cookie === undefined ? {} : { cookie: request.cookie }),
      },
    },
    (incoming) => {
      incoming.on('data', (chunk: Buffer) => {
        state.bytes += chunk.length;
      });
      // a stream the studio cuts (its socket destroyed) closes without an end
      incoming.on('close', () => {
        state.ended = true;
      });
    },
  );
  outgoing.on('error', () => undefined);
  outgoing.end(JSON.stringify({ json: null }));
  return { bytes: () => state.bytes, ended: () => state.ended };
};
