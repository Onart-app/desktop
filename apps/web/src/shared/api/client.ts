import { CLIENT_HEADER, RPC_PREFIX, SIDE_HEADER, SPA_CLIENT_NAME } from '@onart/contracts';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { createORPCVueQueryUtils } from '@orpc/vue-query';

import { shownSide } from '../lib/index.ts';

import type { ApiContract } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

/** The typed oRPC client of the whole studio API. */
export type StudioClient = ContractRouterClient<ApiContract>;

/**
 * A typed client for the studio at `origin` (no trailing slash; `location.origin` in the
 * browser). Every call, the `events` stream included, goes through `fetch` and carries the
 * client header and the side the window shows (`shownSide`), which `EventSource` could not set. With `keepalive` its requests outlive the page
 * (the browser caps them at 64 KiB in flight): for a call made as the page goes away.
 */
export function createStudioClient(
  origin: string,
  { keepalive = false }: { keepalive?: boolean } = {},
): StudioClient {
  const link = new RPCLink({
    url: `${origin}${RPC_PREFIX}`,
    // read at each call: a window that changes side tells the studio from its next call on
    headers: () => ({ [CLIENT_HEADER]: SPA_CLIENT_NAME, [SIDE_HEADER]: shownSide.value }),
    ...(keepalive
      ? { fetch: (request: Request, init: RequestInit) => fetch(request, { ...init, keepalive }) }
      : {}),
  });
  return createORPCClient<StudioClient>(link);
}

/** `@orpc/vue-query` utilities over the client: `orpc.<group>.<procedure>.queryOptions()` and `.key()`. */
export function createStudioQueries(client: StudioClient) {
  return createORPCVueQueryUtils(client);
}

/** The query utilities of the studio API. */
export type StudioQueries = ReturnType<typeof createStudioQueries>;
