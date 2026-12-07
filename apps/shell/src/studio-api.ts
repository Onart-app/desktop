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

import type { MakeWayAnswer, StudioApiPort, SwitchAnswer, UpdateStop } from './ports.ts';
import type { ApiContract, DataFolderRefusalReason, UpdateAct } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

/** The menu waits this long for `system.status` before it shows the server as not answering. */
const STATUS_TIMEOUT_MS = 2000;
/** `memory.load` and `memory.unload` answer at once (the moves run on the GPU lane, `memory.changed` follows), so a short wait. */
const ACT_TIMEOUT_MS = 15_000;
/** `frames.get` for a drag or a reveal: a local read, so a short wait. */
const FRAME_TIMEOUT_MS = 5000;
/** `settings.dataFolderCheck` reads a `studio.db`, so it gets a few seconds. */
const DATA_FOLDER_TIMEOUT_MS = 10_000;

/** The switch stops the old folder's work (up to the launcher's whole stop) and opens the new one. */
const SWITCH_TIMEOUT_MS = 120_000;

/** What `system.switchDataFolder` came to: taken, or why not (busy, the judge's refusal, the old folder back), or no answer. */
const switchAnswer = async (call: () => Promise<unknown>): Promise<SwitchAnswer> => {
  try {
    await call();
    return { ok: true };
  } catch (error) {
    return switchRefusal(error);
  }
};

/**
 * What a failed `system.switchDataFolder` says. Only the server's typed answers tell which folder is in force; anything else (a
 * timeout, a dropped connection, the 503 of a studio still moving) is `unanswered`, and the switch asks the server what it serves.
 */
const switchRefusal = (error: unknown): SwitchAnswer => {
  if (!(error instanceof ORPCError)) return { ok: false, reason: 'unanswered' };
  const data = (error.data ?? {}) as { reason?: unknown; why?: unknown };
  if (error.code === 'CONFLICT' && data.reason === 'busy') return { ok: false, reason: 'busy' };
  if (error.code === 'INVALID_INPUT' && data.reason === 'invalid') {
    return {
      ok: false,
      reason: 'invalid',
      ...(typeof data.why === 'string' ? { why: data.why as DataFolderRefusalReason } : {}),
    };
  }
  return error.code === 'INTERNAL' && data.reason === 'failed'
    ? { ok: false, reason: 'failed' }
    : { ok: false, reason: 'unanswered' };
};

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

/** The data folder's two calls: the judge's verdict on a folder and the switch to it. */
const dataFolderCalls = (
  client: ContractRouterClient<ApiContract>,
): Pick<StudioApiPort, 'dataFolderCheck' | 'switchDataFolder'> => ({
  dataFolderCheck: (path) =>
    client.settings.dataFolderCheck(
      { path },
      { signal: AbortSignal.timeout(DATA_FOLDER_TIMEOUT_MS) },
    ),
  switchDataFolder: (dataDir) =>
    switchAnswer(() =>
      client.system.switchDataFolder(
        { dataDir },
        { signal: AbortSignal.timeout(SWITCH_TIMEOUT_MS) },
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
 * undefined for `NOT_FOUND` and lets every other failure reach the caller; `dataFolderCheck` is the data folder's
 * verdict. Every call has its own time limit.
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
    ...dataFolderCalls(client),
  };
};
