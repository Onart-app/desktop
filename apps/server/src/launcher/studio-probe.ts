import {
  AppError,
  CLIENT_HEADER,
  HealthSchema,
  LAUNCHER_CLIENT_NAME,
  RPC_PREFIX,
  rpcLinkFetch,
} from '@onart/contracts';
import { createORPCClient, ORPCError } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';

import type { Probe, StudioProbe } from './ports.ts';
import type { ApiContract } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

const PROBE_TIMEOUT_MS = 1500;

/** The server answers 503 with the text "starting" until its database is open (create-app's `notReady`). */
const STARTING_STATUS = 503;
const STARTING_BODY = 'starting';

/** The reasons a studio refuses to stop that the launcher passes on: an anonymous session lives, or the studio works (another copy's ask). */
const STOP_REFUSALS: readonly unknown[] = ['anonymous', 'busy'];

/** The server's refusal to stop, as an `AppError` that keeps its `details`; undefined for any other failure. */
const stopRefusal = (error: unknown): AppError | undefined => {
  if (!(error instanceof ORPCError) || error.code !== 'CONFLICT') {
    return undefined;
  }
  const details: unknown = error.data;
  if (typeof details !== 'object' || details === null) {
    return undefined;
  }
  const reason: unknown = Reflect.get(details, 'reason');
  return STOP_REFUSALS.includes(reason)
    ? new AppError('CONFLICT', error.message, { details: { ...details, reason } })
    : undefined;
};

/**
 * Talks to the studio at `url` (`http://127.0.0.1:<port>`): `/health` tells an Onart server
 * (the contract's `Health`, with its PID; a 503 `starting` while its database opens) from a
 * foreign program on the port or from nothing;
 * `shutdown` calls `system.shutdown` with the client header.
 */
export const httpStudioProbe = (url: string): StudioProbe => {
  const client: ContractRouterClient<ApiContract> = createORPCClient(
    new RPCLink({
      url: `${url}${RPC_PREFIX}`,
      fetch: rpcLinkFetch,
      headers: { [CLIENT_HEADER]: LAUNCHER_CLIENT_NAME },
    }),
  );
  return {
    health: async (): Promise<Probe> => {
      let response: Response;
      try {
        response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
      } catch {
        return { kind: 'none' };
      }
      if (response.status === STARTING_STATUS) {
        const text = await response.text().catch(() => '');
        return text.trim() === STARTING_BODY
          ? { kind: 'starting' }
          : { kind: 'foreign', status: response.status };
      }
      const body: unknown = await response.json().catch(() => undefined);
      const health = HealthSchema.safeParse(body);
      return response.ok && health.success
        ? { kind: 'ours', health: health.data }
        : { kind: 'foreign', status: response.status };
    },
    shutdown: async (force, reason) => {
      const input = { ...(force ? { force } : {}), ...(reason === undefined ? {} : { reason }) };
      try {
        await client.system.shutdown(Object.keys(input).length === 0 ? undefined : input, {
          signal: AbortSignal.timeout(PROBE_TIMEOUT_MS * 2),
        });
        return true;
      } catch (error) {
        const refusal = stopRefusal(error);
        if (refusal !== undefined) {
          throw refusal;
        }
        return false;
      }
    },
  };
};
