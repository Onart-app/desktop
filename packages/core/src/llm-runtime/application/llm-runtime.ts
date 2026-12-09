import { AppError, STUDIO_AT_WORK } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { leasedCall, needAtCall, requireReady, runCall } from './llm-call.ts';
import { clientSettings } from './llm-client-settings.ts';
import { keyOf } from './llm-desired.ts';
import { dropHeldLoads, enqueueLoad, look } from './llm-load.ts';
import { dropGoneLoads } from './llm-ready-record.ts';
import { compose, publish } from './llm-status.ts';
import { makeLlmSupervisor } from './llm-supervisor.ts';
import { movesAtOnce } from './llm-target.ts';

import type { LoadLease, Context } from './llm-runtime-context.ts';
import type { LlmRuntime, LlmRuntimeDeps } from './llm-runtime-types.ts';
import type { LlmInstalledList, LlmTask } from '@onart/contracts';
import type { LlmLoadRecord } from './ports.ts';

export type { LlmRuntime, LlmRuntimeConfig, LlmRuntimeDeps } from './llm-runtime-types.ts';

/** Reads the flag through a call: TypeScript cannot know an `await` let `stop()` run meanwhile. */
const isStopped = (ctx: Context): boolean => ctx.stopped;

/**
 * What the debounce timer runs, for a server that is running: when the settings now name another projector or other layers on the
 * card (a place's fine setting) the server restarts at once through the GPU lane, like a place move; any other change of the
 * target (the model, the context, the device) marks it stale. A server that is not running has nothing to restart or to be stale:
 * the change is only stored (nothing starts by itself).
 */
const evaluate = async (ctx: Context, author: LlmTask['author']): Promise<void> => {
  if (ctx.stopped) {
    return;
  }
  const desired = await look(ctx);
  if (isStopped(ctx)) {
    return;
  }
  const changed =
    ctx.supervisor.status().state === 'ready' &&
    desired.kind === 'studio' &&
    keyOf(desired) !== ctx.knownKey;
  const now = changed ? desired.target : undefined;
  if (now !== undefined && ctx.knownTarget !== undefined && movesAtOnce(ctx.knownTarget, now)) {
    ctx.stale = false;
    await enqueueLoad(ctx, author, true);
    return;
  }
  ctx.stale = changed;
  publish(ctx);
};

/** The installed models; the load memory of the files gone is dropped on the way. */
const installedOf = async (ctx: Context): Promise<LlmInstalledList> => {
  const list = await ctx.deps.catalog.list();
  await dropGoneLoads(ctx.deps.loads, () => ctx.deps.catalog.files()).catch((error: unknown) => {
    ctx.deps.onError?.(error);
  });
  return list;
};

/** What the last start of the installed model `id` measured; `undefined` when it is not installed. */
const lastLoadOf = async (ctx: Context, id: string): Promise<LlmLoadRecord | undefined> =>
  (await ctx.deps.catalog.resolve(id)) === undefined
    ? undefined
    : (await ctx.deps.loads.load())[id];

/** A restart's start: the studio runs no server to restart under an external source; a sticky failure is forgotten. */
const forgetFailure = (ctx: Context): void => {
  if (ctx.deps.config().source === 'external') {
    throw new AppError(
      'CONFLICT',
      'The helper uses an external server; the studio runs none to restart',
    );
  }
  ctx.supervisor.clearFailure();
};

/**
 * Takes the pending loads off: a starting one ends its process (the supervisor's `cancelStart`), a queued one ends at its
 * turn without starting anything.
 */
const cancelLoad = (ctx: Context): boolean => {
  const pending = [ctx.loading, ctx.load].filter(
    (lease): lease is LoadLease => lease !== undefined,
  );
  const held = dropHeldLoads(ctx); // a start a pause holds that the slots above no longer name
  if (pending.length === 0) {
    return held;
  }
  for (const lease of pending) {
    lease.abort.abort();
  }
  ctx.load = undefined;
  publish(ctx);
  return true;
};

/** Restarts the debounce timer: changes less than `debounceMs` apart are one. */
const applySettings = (ctx: Context, author: LlmTask['author']): void => {
  ctx.cancelDebounce?.();
  ctx.cancelDebounce = ctx.deps.timers.after(ctx.deps.debounceMs ?? 500, () => {
    ctx.cancelDebounce = undefined;
    const work = evaluate(ctx, author)
      .catch((error: unknown) => {
        if (!ctx.stopped) {
          ctx.deps.onError?.(error);
        }
      })
      .finally(() => ctx.pending.delete(work));
    ctx.pending.add(work);
  });
};

/** The helper is in use: neither an unload nor a park may end it under a call. It names no call, as the queue's refusals name no job. */
const inUse = (): AppError => conflictRefusal('in-use', STUDIO_AT_WORK);

/**
 * The stop an unload and a park share: refuses while a call runs, cancels the load, forgets what the server ran, then ends the process
 * (`stopping` while it goes); `parked` says whether the next call starts it again.
 */
const endServer = async (ctx: Context, parked: boolean): Promise<void> => {
  if (ctx.callsInTurn > 0) {
    throw inUse();
  }
  cancelLoad(ctx);
  ctx.stale = false;
  ctx.knownKey = undefined;
  ctx.knownTarget = undefined;
  ctx.parked = false;
  await ctx.supervisor.stop();
  ctx.parked = parked;
  publish(ctx);
};

/** `unload`: ends the process and the park. */
const unload = (ctx: Context): Promise<void> => endServer(ctx, false);

/**
 * `park`: the same stop as an unload, remembered. A load that is queued or starting is cancelled first, as for
 * an unload; the next call starts the server again.
 */
const park = (ctx: Context): Promise<void> => endServer(ctx, true);

/** The server's process is up or on its way (a `stopped`, `failed` or `stopping` one has nothing to end). */
const isRunning = (ctx: Context): boolean => {
  const { state } = ctx.supervisor.status();
  return state === 'starting' || state === 'ready';
};

/**
 * Looks at the settings and the disk again and publishes the status if it changed; starts nothing and takes no lease. A look that
 * fails is reported, never thrown: it must not hide the result of the act it follows. No look once the runtime stopped.
 */
const lookAgain = async (ctx: Context): Promise<void> => {
  if (ctx.stopped) {
    return;
  }
  try {
    await look(ctx);
  } catch (error) {
    ctx.deps.onError?.(error);
    return;
  }
  if (!isStopped(ctx)) {
    publish(ctx);
  }
};

/**
 * Runs `work` on the GPU lane with the server ended first, in the lane's turn: after the call that holds it, before the queued ones,
 * so nothing starts the server again until `work` is done (a start is a lane item too). `park` leaves the server parked, so the next
 * call starts it again by itself (a change of its flags); without it the server stays off until a load or a call under
 * «Автоматично» (a change of its files). Once `work` settles, done or failed, the runtime looks again: the engine's files may have
 * changed under it.
 */
const underStoppedServer = <T>(
  ctx: Context,
  label: string,
  options: {
    readonly park: boolean;
    /** End the server only if it still runs at the turn (it may have ended while the turn waited). */
    readonly onlyRunning?: boolean;
    readonly signal?: AbortSignal | undefined;
  },
  work: () => Promise<T>,
): Promise<T> =>
  ctx.deps.lease(
    async () => {
      if (options.onlyRunning !== true || isRunning(ctx)) {
        await endServer(ctx, options.park);
      }
      try {
        return await work();
      } finally {
        await lookAgain(ctx);
      }
    },
    {
      lease: { id: ctx.deps.ids.next('llmTask'), kind: 'load', label, author: 'user' },
      outlivesPause: true, // a pause that dropped it would leave old flags running, or fail a build fetched already
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    },
  );

/**
 * The server takes new start flags: a running one is ended once no call holds it and comes back with them at the next call (it is
 * parked). A server that does not run only has them stored, and nothing is started.
 */
const applyFlags = async (ctx: Context): Promise<void> => {
  if (ctx.stopped || !isRunning(ctx)) {
    return;
  }
  await underStoppedServer(
    ctx,
    'llama.cpp',
    { park: true, onlyRunning: true },
    () => Promise.resolve(), // the lease is the act: the server is parked in its turn
  );
};

/** The runtime's context: the supervisor of the process (it publishes the status on every change) and the empty state. */
const makeContext = (deps: LlmRuntimeDeps): Context => {
  const ctx: Context = {
    deps,
    supervisor: makeLlmSupervisor({
      launcher: deps.launcher,
      probe: deps.probe,
      records: deps.records,
      logs: deps.logs,
      info: deps.info,
      portProbe: deps.portProbe,
      clock: deps.clock,
      sleep: deps.sleep,
      exe: deps.exe,
      logFile: deps.logFile,
      slotDir: deps.slotDir,
      extraArgs: deps.extraArgs,
      ports: deps.ports,
      freeMb: () => deps.checkRoom(0).then((room) => room.freeMb),
      loads: deps.loads,
      onChange: () => {
        publish(ctx);
      },
      ...(deps.onError === undefined ? {} : { onError: deps.onError }),
    }),
    knownKey: undefined,
    knownTarget: undefined,
    load: undefined,
    loading: undefined,
    inCall: undefined,
    callsInTurn: 0,
    wantedModel: undefined,
    staticState: undefined,
    stale: false,
    forceCpu: false,
    parked: false,
    cause: undefined,
    overlay: { key: '', since: deps.clock.now().toISOString() },
    published: undefined,
    cancelDebounce: undefined,
    pending: new Set(),
    stopped: false,
  };
  return ctx;
};

/** `stop`: ends the process (verified), the pending change and the park; the studio's shutdown calls it. */
const stopRuntime = async (ctx: Context): Promise<void> => {
  ctx.stopped = true;
  ctx.parked = false;
  ctx.cancelDebounce?.();
  ctx.cancelDebounce = undefined;
  await ctx.supervisor.stop();
  publish(ctx);
};

/**
 * Builds the studio's llama-server runtime: the supervisor of the process, the catalog it
 * reads the active model from, and the rules that tie it to the GPU lane. The server starts only by a `load` (the user's,
 * an agent's, or the setting's for a job or call): never at boot, never by a call, never on a settings change (3.88 L1, L2).
 */
export const makeLlmRuntime = (deps: LlmRuntimeDeps): LlmRuntime => {
  const ctx = makeContext(deps);
  return {
    status: () => compose(ctx),
    refresh: async () => {
      if (!ctx.stopped) {
        await look(ctx);
      }
      publish(ctx);
      return compose(ctx);
    },
    installed: () => installedOf(ctx),
    lastLoad: (id) => lastLoadOf(ctx, id),
    boot: async () => {
      await ctx.supervisor.reap();
      await look(ctx);
      publish(ctx);
    },
    applySettings: (author = 'user') => {
      applySettings(ctx, author);
    },
    load: async (author = 'user', options) => {
      const restart = options?.restart === true;
      if (restart) {
        forgetFailure(ctx);
      }
      const load = await enqueueLoad(ctx, author, restart, options);
      await load.done;
    },
    unload: () => unload(ctx),
    park: () => park(ctx),
    applyFlags: () => applyFlags(ctx),
    withServerStopped: (label, work, signal) =>
      underStoppedServer(ctx, label, { park: false, signal }, work),
    parked: () => ctx.parked,
    cause: () => ctx.cause,
    startFreeMb: () => ctx.supervisor.startFreeMb(),
    leasedCall: (options, work) => leasedCall(ctx, options, work),
    cancelLoad: () => cancelLoad(ctx),
    requireReady: async () => {
      await requireReady(ctx);
    },
    call: (signal, call) => runCall(ctx, signal, call),
    clientSource: (call) => clientSettings(ctx, call),
    needMb: async () => needAtCall(ctx),
    stop: () => stopRuntime(ctx),
    settled: async () => {
      while (ctx.pending.size > 0) {
        await Promise.all([...ctx.pending]);
      }
    },
  };
};
