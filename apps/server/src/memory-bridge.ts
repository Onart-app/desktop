/**
 * The bridge between the queue and the model memory. The queue's
 * `PartMemory` port and the memory service's engine port are both here: the held parts come from the service's own
 * `memory.changed` events (so the queue's synchronous reads need no await), and every engine call goes to the engine that
 * serves the part's key. The service is bound late (`bind`), because the scheduler that reads the bridge is built first.
 */
import { AppError, noRoomToLoad, partName, PAUSED_REASON, presenceStateOf } from '@onart/contracts';
import { conflictRefusal } from '@onart/core';

import type { EngineSetup } from './engines.ts';
import type { PreviewDecoders } from './preview-decoders.ts';
import type {
  EventBus,
  EngineRegistry,
  GpuProbe,
  MemoryEngine,
  MemoryService,
  PartMemory,
} from '@onart/core';
import type {
  EngineKind,
  EngineStatus,
  MemoryActResult,
  MemoryPart,
  MemoryPartKey,
  ModelMemory,
} from '@onart/contracts';
import type { Engine, EngineLatent, EnginePart } from '@onart/core';

/** What an engine holds and measures (the engine port's `memory`). */
type EngineMemory = Awaited<ReturnType<NonNullable<Engine['memory']>>>;

/**
 * The state a wait for parts ends in: held in VRAM or RAM (`loaded`), out of VRAM and still held (`ram`), or out of memory
 * (`out`: absent, or failed to leave; the failure is on the row, not a reason to stop the wait).
 */
type Want = 'loaded' | 'ram' | 'out';

/** What an engine without a memory reading holds: nothing (the stub, before any run). */
const NOTHING_HELD: EngineMemory = { held: [], untracked: [], reservedBytes: 0, allocatedBytes: 0 };

/** The bridge the queue and the memory service share (see the module comment). */
export interface MemoryBridge {
  /** The queue's `PartMemory` (`apps/server` gives it to `makeScheduler`). */
  readonly partMemory: PartMemory;
  /** The engine port the memory service drives: each part goes to the engine that serves it (`noteParts`). */
  readonly engine: MemoryEngine;
  /** Records the engine kind that serves these parts, and returns them (what `partsOf` reads through). */
  noteParts(kind: EngineKind, parts: readonly EnginePart[]): readonly EnginePart[];
  /** Late-binds the service once it is built; acts before that answer `INTERNAL`. */
  bind(service: MemoryService): void;
  /** Passes an engine's lifecycle to the service (`setEngine`); a failed engine's parts leave memory (`engineStopped`). */
  engineState(status: EngineStatus): void;
  /**
   * Waits until each key is in the wanted state: `loaded` (held in VRAM or RAM) or `ram` (out of VRAM, still held).
   * A failed part rejects with its error; an aborted wait cancels its loads and rejects `CANCELLED`.
   */
  settle(keys: readonly MemoryPartKey[], want: Want, signal?: AbortSignal): Promise<void>;
  /**
   * Takes a fresh reading (a `memory.status` answer, or the service's status before a submit): the queue's synchronous
   * `held` and `loading` read it, so a part that was never announced on the bus (a stub's default, a boot reading) counts.
   */
  adopt(status: ModelMemory): void;
}

/** What the bridge's functions share: the bus, the engines, the service once bound, and the last reading. */
interface BridgeState {
  readonly bus: EventBus;
  readonly registry: EngineRegistry;
  /** The GPU read for each room judgement: the service's own reading is cached for a second, a judgement is not. */
  readonly gpu: GpuProbe;
  readonly kindOf: Map<MemoryPartKey, EngineKind>;
  /** The weight file of each diffusion part the studio has named, so a latent format the engine reports for a held part is told with its file. */
  readonly diffusionFileOf: Map<MemoryPartKey, string>;
  /** Told the latent format the engine reports for a weight file (what `previewDecoder` is learned from). */
  readonly onLatent: ((file: string, latent: EngineLatent) => void) | undefined;
  latest: ModelMemory | undefined;
  service: MemoryService | undefined;
}

/** The service, or `INTERNAL` while the memory is not wired yet. */
const serviceOf = (state: BridgeState): MemoryService => {
  if (state.service === undefined) {
    throw new AppError('INTERNAL', 'The model memory is not wired yet');
  }
  return state.service;
};

/** A refusal of the service (`memory.load` / `unload` answers `refused`) as the error a waiting caller gets. */
const refusalError = (refused: MemoryActResult['refused'][number]): AppError =>
  refused.code === 'NO_ROOM'
    ? new AppError('GPU_BUSY', refused.message, {
        details: { reason: 'no-room', room: refused.room },
      })
    : conflictRefusal('in-use', refused.message, { key: refused.key });

/** Whether a part is in the wanted state (`ram` also when the service does not know the part). */
const isReady = (part: MemoryPart | undefined, want: Want): boolean => {
  if (want === 'out') {
    return part === undefined || part.state === 'absent' || part.state === 'failed';
  }
  return want === 'loaded'
    ? part?.state === 'loaded'
    : part === undefined || (part.state === 'loaded' && part.place === 'ram');
};

/**
 * What a part that left memory under a `loaded` wait tells its waiter: the refusal its row holds (an act that waited for the GPU's
 * turn was refused there), a pause's take-off of a job's automatic load (it comes back with the job on resume), or a plain
 * cancel. A load the user or an agent asked for is held through a pause, its part reading `waiting`: its wait goes on.
 */
const goneError = (gone: MemoryPart): AppError => {
  if (gone.room !== undefined) {
    return new AppError('GPU_BUSY', noRoomToLoad(partName(gone)), {
      details: { reason: 'no-room', room: gone.room },
    });
  }
  return gone.cause?.kind === 'pause'
    ? new AppError('CANCELLED', `${partName(gone)} was taken off by a pause`, {
        details: { reason: PAUSED_REASON },
      })
    : new AppError('CANCELLED', `${partName(gone)} left memory before it loaded`);
};

/** The longest a wait for a part to settle lasts: the lane times a hold at 300 s, so this only ends a wait nothing else ends. */
const SETTLE_TIMEOUT_MS = 10 * 60_000;

/**
 * Waits for the keys (see `MemoryBridge.settle`): re-checked on every reading the bus carries. A `loaded` wait ends with
 * `CANCELLED` when a part it was following leaves memory (cancelled by the user or an agent, or an item dropped), so no
 * caller hangs; a wait that outlives `SETTLE_TIMEOUT_MS` ends with `ENGINE_FAILED`. Every subscription and timer ends with it.
 */
const settleParts = (
  state: BridgeState,
  keys: readonly MemoryPartKey[],
  want: Want,
  signal?: AbortSignal,
): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    /** The keys seen in flight (loading, waiting or loaded) during this wait: only these can be cancelled under it. */
    const inFlight = new Set<MemoryPartKey>();
    let stop = (): void => undefined;
    const timer = setTimeout(() => {
      finish(
        new AppError('ENGINE_FAILED', 'The part did not settle in time', {
          details: { kind: 'other' },
        }),
      );
    }, SETTLE_TIMEOUT_MS);
    const finish = (error?: AppError): void => {
      stop();
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (error === undefined) resolve();
      else reject(error);
    };
    const onAbort = (): void => {
      for (const key of keys) state.service?.cancel(key);
      finish(new AppError('CANCELLED', 'The load was cancelled'));
    };
    const check = (): void => {
      const parts = keys.map((key) => state.latest?.parts.find((part) => part.key === key));
      for (const part of parts) {
        if (part !== undefined && part.state !== 'absent') inFlight.add(part.key);
      }
      const failed = want === 'out' ? undefined : parts.find((part) => part?.state === 'failed');
      const gone = parts.find(
        (part) => want === 'loaded' && part?.state === 'absent' && inFlight.has(part.key),
      );
      if (failed !== undefined) {
        finish(
          new AppError('ENGINE_FAILED', failed.error?.message ?? 'The part could not be loaded', {
            details: { kind: 'other' },
          }),
        );
      } else if (gone !== undefined) {
        finish(goneError(gone));
      } else if (parts.every((part) => isReady(part, want))) {
        finish();
      }
    };
    stop = state.bus.subscribe((event) => {
      if (event.type === 'memory.changed') check();
    });
    signal?.addEventListener('abort', onAbort, { once: true });
    check();
  });

/** The queue's `PartMemory` over the state: held and loading from the last reading; acts through the service. */
const partMemoryOf = (state: BridgeState): PartMemory => {
  const partsWhere = (match: (part: MemoryPart) => boolean): Set<MemoryPartKey> =>
    new Set((state.latest?.parts ?? []).filter(match).map((part) => part.key));
  return {
    held: () => partsWhere((part) => part.state === 'loaded' || part.state === 'offloading'),
    loading: () => partsWhere((part) => part.state === 'waiting' || part.state === 'loading'),
    // until the service is bound nothing is judged: the queue fails no job for want of a table
    knows: (key) => state.service?.knows(key) ?? true,
    onChange: (listener) =>
      state.bus.subscribe((event) => {
        if (event.type === 'memory.changed') listener(event.data.change?.cause);
      }),
    room: async (inUse) => {
      // The table's own snapshot (the status bar's figures); only the GPU's free VRAM and its processes are read afresh.
      const snapshot = await serviceOf(state).room(inUse);
      const fresh = await state.gpu.read().catch(() => null);
      return snapshot.gpu === null || fresh === null
        ? snapshot
        : {
            ...snapshot,
            gpu: { totalMb: snapshot.gpu.totalMb, freeMb: fresh.freeMb },
            foreign: fresh.foreign.map((other) => other.name),
          };
    },
    load: async (keys, to, cause, signal) => {
      const result = await serviceOf(state).load({
        keys,
        cause,
        ...(to === undefined ? {} : { to }),
      });
      // a fixed place's refusal first: it ends the job, where any other only makes it wait
      const refused = result.refused.find((one) => one.room?.fixed === true) ?? result.refused[0];
      if (refused !== undefined) {
        throw refusalError(refused);
      }
      await settleParts(state, keys, 'loaded', signal);
    },
    offloadAll: async (cause) => {
      // OOM recovery: every held engine part with weights in VRAM (a split one too) to RAM, through the service's lane so
      // the change is written with its cause (`recovery`) and the transitions ring keeps it. The job that failed no longer
      // uses them: a status poll may have marked them in use, which would refuse the unload.
      const keys = (state.latest?.parts ?? [])
        .filter((part) => part.role !== 'llm' && part.state === 'loaded' && part.place !== 'ram')
        .map((part) => part.key);
      if (keys.length === 0) return;
      const service = serviceOf(state);
      for (const key of keys) service.setUse(key, null);
      const result = await service.unload({ keys, to: 'ram', cause });
      const refused = result.refused[0];
      if (refused !== undefined) {
        throw refusalError(refused);
      }
      await settleParts(state, keys, 'ram');
    },
    switchTo: async (parts, by, signal) => {
      const keys = serviceOf(state).releaseOldSetup({ keys: parts.map((part) => part.key), by });
      if (keys.length > 0) await settleParts(state, keys, 'out', signal);
    },
    parkLlm: (cause) => serviceOf(state).parkLlm(cause),
    takeLoadsOff: () => {
      serviceOf(state).takeLoadsOff();
    },
    giveLoadsBack: () => {
      serviceOf(state).giveLoadsBack();
    },
    engineStopped: (by) => {
      serviceOf(state).engineStopped(by);
    },
  };
};

/** The memory service's engine port: each call goes to the engine that serves the part (`noteParts`). */
const engineOf = (state: BridgeState): MemoryEngine => {
  const engineFor = (kind: EngineKind): Engine => {
    const entry = state.registry.get(kind);
    if (entry === undefined) {
      throw new AppError('INTERNAL', `No engine of kind ${kind}`, { details: { kind } });
    }
    return entry.engine;
  };
  return {
    hold: async (parts, place, signal) => {
      await groupByKind(
        state,
        parts,
        (part) => part.key,
        async (kind, group) => {
          await engineFor(kind).hold?.(group, place, signal);
        },
      );
    },
    offload: async (keys) => {
      await groupByKind(
        state,
        keys,
        (key) => key,
        async (kind, group) => {
          await engineFor(kind).offload?.(group);
        },
      );
    },
    release: async (keys) => {
      await groupByKind(
        state,
        keys,
        (key) => key,
        async (kind, group) => {
          await engineFor(kind).release?.(group);
        },
      );
    },
    // Every engine's reading together: a stub holds parts too, and a reading that left them out would drop them.
    memory: async () => {
      const readings = await Promise.all(
        state.registry
          .all()
          .map(async (entry) => (entry.engine.memory ? entry.engine.memory() : NOTHING_HELD)),
      );
      for (const reading of readings) {
        learnLatents(state, reading);
      }
      return {
        held: readings.flatMap((reading) => reading.held),
        untracked: readings.flatMap((reading) => reading.untracked),
        reservedBytes: readings.reduce((total, reading) => total + reading.reservedBytes, 0),
        allocatedBytes: readings.reduce((total, reading) => total + reading.allocatedBytes, 0),
        loading: readings.find((reading) => reading.loading !== undefined)?.loading,
      };
    },
  };
};

/** Tells `onLatent` what a reading reports of the latents of held diffusion parts the studio knows the file of. */
const learnLatents = (state: BridgeState, reading: EngineMemory): void => {
  for (const part of reading.held) {
    const file = state.diffusionFileOf.get(part.key);
    if (part.latent !== undefined && file !== undefined) {
      state.onLatent?.(file, part.latent);
    }
  }
};

/** Groups `items` by the engine kind that serves their key and calls `act` once per kind. */
const groupByKind = async <T>(
  state: BridgeState,
  items: readonly T[],
  keyOf: (item: T) => MemoryPartKey,
  act: (kind: EngineKind, group: T[]) => Promise<void>,
): Promise<void> => {
  const groups = new Map<EngineKind, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const kind = state.kindOf.get(key);
    if (kind === undefined || state.registry.get(kind) === undefined) {
      throw new AppError('INTERNAL', `No engine serves the part ${key}`, { details: { key } });
    }
    groups.set(kind, [...(groups.get(kind) ?? []), item]);
  }
  for (const [kind, group] of groups) {
    await act(kind, group);
  }
};

/** The bridge over the engine registry and the bus (built in the work side, before the scheduler exists). */
export const makeMemoryBridge = ({
  bus,
  registry,
  gpu,
  decoders,
}: {
  bus: EventBus;
  registry: EngineSetup['registry'];
  gpu: GpuProbe;
  /** Told the latent format the engine reports for each weight file (every reading). */
  decoders?: Pick<PreviewDecoders, 'learn'> | undefined;
}): MemoryBridge => {
  const state: BridgeState = {
    bus,
    registry,
    gpu,
    onLatent: decoders?.learn,
    kindOf: new Map(),
    diffusionFileOf: new Map(),
    latest: undefined,
    service: undefined,
  };
  // First subscriber: the reading of every `memory.changed` the service publishes, and the environment's state as it moves
  // (the status says from it why there is no engine to start).
  bus.subscribe((event) => {
    if (event.type === 'memory.changed') {
      state.latest = event.data.status;
    } else if (event.type === 'environment.status') {
      state.service?.setInstall(presenceStateOf(event.data));
    }
  });
  const engine = engineOf(state);
  return {
    partMemory: partMemoryOf(state),
    engine,
    noteParts: (kind, parts) => {
      for (const part of parts) {
        state.kindOf.set(part.key, kind);
        if (part.role === 'diffusion' && part.file !== undefined) {
          state.diffusionFileOf.set(part.key, part.file);
        }
      }
      return parts;
    },
    bind: (service) => {
      state.service = service;
    },
    engineState: (status) => {
      state.service?.setEngine({ state: status.state });
      if (status.state === 'failed') {
        state.service?.engineStopped('crash');
      }
    },
    settle: (keys, want, signal) => settleParts(state, keys, want, signal),
    adopt: (status) => {
      state.latest = status;
    },
  };
};
