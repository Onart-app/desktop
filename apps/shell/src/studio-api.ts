import {
  CLIENT_HEADER,
  progressFraction,
  RPC_PREFIX,
  rpcLinkFetch,
  SHELL_CLIENT_NAME,
  UpdateWaitSchema,
} from '@onart/contracts/light';
import { createORPCClient, ORPCError } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';

import type { MakeWayAnswer, StudioApiPort, UpdateStop } from './ports.ts';
import type { ApiContract, UpdateAct } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

/** The menu waits this long for `system.status` before it shows the server as not answering. */
const STATUS_TIMEOUT_MS = 2000;
/** `memory.load` and `memory.unload` answer at once (the moves run on the GPU lane, `memory.changed` follows), so a short wait. */
const ACT_TIMEOUT_MS = 15_000;
/** `frames.get` for a drag or a reveal: a local read, so a short wait. */
const FRAME_TIMEOUT_MS = 5000;
/** Why a studio's `stopping` act is stopping: the other copy's ask, or the installer it names; undefined for neither. */
const stopOf = (act: Extract<UpdateAct, { state: 'stopping' }>): UpdateStop | undefined => {
  if (act.reason === 'other-copy') return { kind: 'other-copy' };
  return act.installer === undefined ? undefined : { kind: 'installer', name: act.installer };
};

/** What the other copy's `system.shutdown` came to: the typed refusals (it works, a session lives) apart from no answer at all. */
const makeWayAnswer = async (call: () => Promise<unknown>): Promise<MakeWayAnswer> => {
  try {
    await call();
    return { ok: true };
  } catch (error) {
    if (!(error instanceof ORPCError) || error.code !== 'CONFLICT') {
      return { ok: false, refusal: { kind: 'unanswered' } };
    }
    const data = (error.data ?? {}) as { reason?: unknown; holds?: unknown };
    if (data.reason === 'anonymous') return { ok: false, refusal: { kind: 'anonymous' } };
    const holds = UpdateWaitSchema.array().safeParse(data.holds);
    return {
      ok: false,
      refusal: { kind: 'busy', holds: holds.success ? holds.data.map((hold) => hold.kind) : [] },
    };
  }
};

/** The calls about a studio that stops: why this one is stopping, and the ask to the other copy's studio to stop. */
const stopCalls = (
  client: ContractRouterClient<ApiContract>,
): Pick<StudioApiPort, 'updateStop' | 'makeWay'> => ({
  updateStop: () =>
    noAnswer(async () => {
      const { act } = await client.update.status(undefined, {
        signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
      });
      return act.state === 'stopping' ? stopOf(act) : undefined;
    }),
  makeWay: () =>
    makeWayAnswer(() =>
      client.system.shutdown(
        { reason: 'other-copy' },
        { signal: AbortSignal.timeout(ACT_TIMEOUT_MS) },
      ),
    ),
});

/** What `call` answers, or undefined when the studio does not (every failure of a read that only warns is «no answer»). */
const noAnswer = async <T>(call: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await call();
  } catch {
    return undefined;
  }
};

/**
 * The studio's API for the tray: a typed oRPC client of `origin()`
 * (`http://127.0.0.1:<port>`, read at each call: the port can change) with the client header. `status` (`system.status`,
 * the queue's busy warnings), `downloads` (`models.downloads`, how many are in flight), `anonymousActive`
 * (`anonymous.status`, the look routes' door) and `memory` (`memory.status`, the tray's rows) turn every failure
 * into «no answer»;
 * `loadChosen` and `unloadAll` (`memory.load` / `memory.unload`) let a rejection reach the caller. `framePath` answers
 * undefined for `NOT_FOUND` and lets every other failure reach the caller. Every call has its own time limit.
 */
export const orpcStudioApi = (origin: () => string): StudioApiPort => {
  const client: ContractRouterClient<ApiContract> = createORPCClient(
    new RPCLink({
      url: () => `${origin()}${RPC_PREFIX}`,
      fetch: rpcLinkFetch,
      headers: { [CLIENT_HEADER]: SHELL_CLIENT_NAME },
    }),
  );
  return {
    status: () =>
      noAnswer(() =>
        client.system.status(undefined, { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) }),
      ),
    downloads: () =>
      noAnswer(async () => {
        const { downloads } = await client.models.downloads(undefined, {
          signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
        });
        return downloads.length;
      }),
    anonymousActive: () =>
      noAnswer(async () => {
        const status = await client.anonymous.status(undefined, {
          signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
        });
        return status.active;
      }),
    memory: () =>
      noAnswer(() => client.memory.status({}, { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) })),
    jobFraction: (id) =>
      noAnswer(async () => {
        const job = await client.jobs.get(
          { id },
          { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) },
        );
        return progressFraction(job) ?? undefined;
      }),
    loadChosen: () =>
      client.memory.load(
        { targets: [{ chosen: true }] },
        { signal: AbortSignal.timeout(ACT_TIMEOUT_MS) },
      ),
    unloadAll: () =>
      client.memory.unload({ targets: 'all' }, { signal: AbortSignal.timeout(ACT_TIMEOUT_MS) }),
    framePath: async (id) => {
      try {
        const frame = await client.frames.get(
          { id },
          { signal: AbortSignal.timeout(FRAME_TIMEOUT_MS) },
        );
        return frame.files.image.win;
      } catch (error) {
        if (error instanceof ORPCError && error.code === 'NOT_FOUND') return undefined;
        throw error;
      }
    },
    dragPath: async (id) => {
      try {
        const { path } = await client.frames.dragFile(
          { id },
          { signal: AbortSignal.timeout(FRAME_TIMEOUT_MS) },
        );
        return path.win;
      } catch (error) {
        if (error instanceof ORPCError && error.code === 'NOT_FOUND') return undefined;
        throw error;
      }
    },
    ...stopCalls(client),
  };
};
