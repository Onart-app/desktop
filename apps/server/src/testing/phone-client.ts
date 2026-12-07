import { request as httpRequest } from 'node:http';

import { CLIENT_HEADER, RPC_PREFIX } from '@onart/contracts';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';

import type { ApiContract } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

/**
 * A `fetch` that sends the request to the studio on `127.0.0.1:<port>` with `host` as its `Host`, bodies (multipart
 * too) intact, and `user` as the Tailscale user when given. The built-in fetch cannot set `Host`; the request goes by hand,
 * the way Tailscale Serve would send it.
 */
export const phoneFetch =
  (port: number, host: string, user?: string) =>
  async (request: Request): Promise<Response> => {
    const body = request.method === 'GET' ? undefined : Buffer.from(await request.arrayBuffer());
    const headers = Object.fromEntries(request.headers.entries());
    return new Promise((resolve, reject) => {
      const outgoing = httpRequest(
        {
          host: '127.0.0.1',
          port,
          path: new URL(request.url).pathname + new URL(request.url).search,
          method: request.method,
          headers: {
            ...headers,
            host,
            ...(user === undefined ? {} : { 'tailscale-user-login': user }),
          },
        },
        (incoming) => {
          const chunks: Buffer[] = [];
          incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
          incoming.on('end', () => {
            resolve(
              new Response(Buffer.concat(chunks), {
                status: incoming.statusCode ?? 0,
                headers: Object.fromEntries(
                  Object.entries(incoming.headers).flatMap(([key, value]) =>
                    typeof value === 'string' ? [[key, value]] : [],
                  ),
                ),
              }),
            );
          });
        },
      );
      outgoing.on('error', reject);
      outgoing.end(body);
    });
  };

/**
 * A client whose requests reach the studio on `127.0.0.1:<port>` with `host` as their `Host`; `client` is its
 * `x-onart-client` (`web` makes it the user's SPA on his phone, the default is a stranger's).
 */
export const phoneClient = (
  port: number,
  host: string,
  client = 'phone-test',
): ContractRouterClient<ApiContract> =>
  createORPCClient(
    new RPCLink({
      url: `http://${host}${RPC_PREFIX}`,
      headers: { [CLIENT_HEADER]: client },
      fetch: phoneFetch(port, host),
    }),
  );
