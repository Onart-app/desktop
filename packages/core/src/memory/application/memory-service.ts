import { engineExit, planLoad, planUnload, unloadPart } from './acts.ts';
import { makeLlmRoom } from './llm-room.ts';
import { restoreParts } from './load-plan.ts';
import { planSwitchRelease } from './switch-release.ts';
import { makeIdleTimer } from './idle-timer.ts';
import { makeModeFollower } from './placement-mode.ts';
import type { IdleTimer } from './idle-timer.ts';
import { makeLane } from './lane.ts';
import { holdOvertaken } from './lane-held.ts';
import { makePartTable } from './part-table.ts';
import { makeProbe } from './probe.ts';
import { makeReconciler } from './reconcile.ts';
import { actsOnRows } from './table-members.ts';
import { makeTurnActs } from './turn-acts.ts';

import { actCause } from '../domain/causes.ts';
import { submitOffer } from '../domain/room.ts';

import type { RoomSnapshot } from '../domain/room.ts';

import type { ActContext, LoadRequest, UnloadRequest } from './acts.ts';
import type { Lane } from './lane.ts';
import type { EngineLife, PartTable, Transition } from './part-table.ts';
import type { Probe } from './probe.ts';
import type { SwitchRequest } from './switch-release.ts';
import type {
  Clock,
  EnginePart,
  EventBus,
  GpuProbe,
  GpuTurn,
  LlmResidency,
  MemoryConfig,
  MemoryEngine,
  MemoryProbe,
  PartDemand,
  ProcessMemory,
  Timers,
} from './ports.ts';
import type {
  EnvironmentStatus,
  LoadType,
  MemoryActResult,
  MemoryCause,
  MemoryPart,
  MemoryPartKey,
  ModelId,
  ModelMemory,
} from '@onart/contracts';

export type { LoadRequest, UnloadRequest } from './acts.ts';
export type { Transition } from './part-table.ts';

/** One part of the chosen set: its engine descriptor, its name and models, where it computes, its size and type. */
export interface ChosenPart {
  readonly spec: EnginePart;
  readonly name: string;
  readonly models: readonly ModelId[];
  /** Where the part computes: an encoder that runs on the CPU lives in RAM only. */
  readonly device: 'gpu' | 'cpu';
  /** A text encoder only: its variant in use may run on the CPU (the manifest's `cpu`); absent is no. */
  readonly cpuAllowed?: boolean;
  /** With `cpuAllowed`: its key while the video card computes it, under which its fixed place is kept. */
  readonly gpuKey?: MemoryPartKey;
  /**
   * A helper's companion file (a file its row needs beside its primary one, as SeedVR2's VAE): the key of the helper's primary part.
   * The status counts it in that part's row and an act on the row reaches it; absent, the part stands in a row of its own.
   */
  readonly partOf?: MemoryPartKey;
  readonly sizeMb: number | null;
  readonly sizeFrom: 'memory' | 'file' | 'estimate';
  /** Its type is «Автоматично». */
  readonly auto: boolean;
  /** The switch that governs the part: a procedure's (`PROCEDURE_LOAD_TYPE`), whatever its loader's role; absent, the role's. Every reader reads this fact. */
  readonly loadType?: LoadType | undefined;
}

/** Where the studio's memory stands: the chosen parts, the held ones, the lane and the transitions. */
export interface MemoryService {
  /** Replaces the chosen set: the parts the panel's models name. Held parts outside it stay, «Також у памʼяті». */
  choose(parts: readonly ChosenPart[]): void;
  /** Records the job or the LLM task that holds a part now; `null` when none does. An idle part starts counting from here. */
  setUse(key: MemoryPartKey, use: MemoryPart['use']): void;
  /**
   * The engine's lifecycle as the window shows it (the supervisor's state). The alert row is the
   * service's own: `engineStopped` sets it when a job needs a part the exit took.
   */
  setEngine(engine: EngineLife | null): void;
  /**
   * The environment's state (`environment.status`), told at start and at each change: the status names from it why there is no
   * engine to start (`engine.absent`), and a change of that reason is announced. The one source; nothing else tracks an install.
   */
  setInstall(install: EnvironmentStatus['state']): void;
  /**
   * A reading, then the whole status (`memory.status`). The caller filters the parts it wants. A reading is reused for a
   * second; `fresh` takes a new one (a submit that has just named new parts of the engine, so it judges what is held now).
   */
  status(options?: { readonly fresh?: boolean }): Promise<ModelMemory>;
  /**
   * Judges the room of each part (part by part) on a fresh reading and queues the accepted ones on the lane,
   * each placed as `request.to` says. Answers at once: `started` are queued, `refused` carry their room. A part in flight
   * is skipped; a part already held is moved to the placement (the same placement is nothing to do).
   */
  load(request: LoadRequest): Promise<MemoryActResult>;
  /** Queues an unload: a part in use or busy is refused; the rest step to RAM or leave memory. */
  unload(request: UnloadRequest): Promise<MemoryActResult>;
  /**
   * `load` for the user or an agent: at the GPU lane's turn, after the running job and before the queued ones, so the
   * engine never meets it beside a job. The turn lasts until the parts are in place. With the lane free it answers as `load`.
   * While the lane is held (a job, a helper call or another act) it answers `started` with every key at once — taken, not
   * begun — and the act runs detached: the absent or failed parts read `waiting`, a held part a job uses takes its placement now
   * and moves after the job, a refusal at the turn (`NO_ROOM`) goes to the part's row (`room`), a failure to its `failed` state,
   * and `cancel` of a part takes it off the act with no error. The helper alone is no engine act: it goes straight to `load`.
   * @throws {AppError} `NOT_FOUND` `unknown-part` for a key the table does not know (nothing queued); with the lane free, what `load` throws.
   */
  loadAtTurn(request: LoadRequest): Promise<MemoryActResult>;
  /**
   * `unload` for the user or an agent, at the GPU lane's turn as `loadAtTurn`. A part the running job uses is refused `IN_USE`
   * now (judged at the turn it would be free); the other parts wait for the job, answer `started` at once while the lane is
   * held, and leave after it.
   * @throws {AppError} `NOT_FOUND` `unknown-part` for a key the table does not know (nothing queued).
   */
  unloadAtTurn(request: UnloadRequest): Promise<MemoryActResult>;
  /**
   * A job's switch of model: queues the release of the held parts that served only the setup before it (cause `switch`,
   * `by` the job's model) and answers their keys at once. Called inside the job's own GPU-lane item, so it takes no turn; the
   * engine is never stopped by it. Releases nothing for a model that is merely chosen: only a job's turn calls it.
   */
  releaseOldSetup(request: SwitchRequest): MemoryPartKey[];
  /** Whether the table has a row for the part: a job that names a part no row exists for can never load it (`unknown-part`). */
  knows(key: MemoryPartKey): boolean;
  /**
   * Parks the helper: stops our LLM server to give its VRAM to a frame, keeping its placement; the next call
   * starts it again. Only a loaded helper placed `auto` that no call uses is parked. Resolves when the server is gone: `true`
   * when it was parked, `false` when it was not the helper's to park (placed `vram` or `ram`, not loaded, in use, external).
   */
  parkLlm(cause: MemoryCause): Promise<boolean>;
  /**
   * Makes `needMb` of VRAM for the helper's own start (a call that brings the server up): steps our `auto` engine parts no job
   * uses to RAM, as the lane's LLM load does. Called at the start's own turn, also from inside the lane's
   * load of the helper: the parts a job used when the load was queued may be free by then. Nothing when
   * nothing needs to move.
   */
  makeRoomForLlm(needMb: number): Promise<void>;
  /**
   * Whether a start of the helper that needs `needMb` of VRAM stays within the studio's VRAM ceiling, the VRAM it holds now
   * not counted against it (the server it replaces is gone by then). Always true with no ceiling.
   */
  llmWithinVramCap(needMb: number): Promise<boolean>;
  /**
   * Stops a queued or running load of one part (`memory.cancel`); a running load is aborted, its part released. A placement
   * the part took while a job used it stays: it is a choice of its own, and the part goes there after the job. A load a
   * pause holds for the part is taken off too: it does not come back.
   */
  cancel(key: MemoryPartKey): boolean;
  /**
   * A pause's take-off of the loads (`Scheduler.pause`): every load that has not begun, and every act still waiting for the GPU lane's
   * turn, leaves. The user's and the agents' acts are held for the resume (`giveLoadsBack`): their parts read `waiting` with the
   * act's own cause, and a load that reads the GPU while the pause comes is held the same way and answers `started`. A job's
   * automatic load, an idle step and the rest leave with the cause `pause` (the part reads `absent`); the job's own sweep asks again.
   * The helper's start the runtime has is left to the scheduler's hold (it ends the server and runs again on resume; its part reads
   * `loading`). A part the engine is reading finishes and stays held (the engine is interrupted only between nodes). True when
   * anything was taken off.
   */
  takeLoadsOff(): boolean;
  /**
   * The pause is released (`Scheduler.resume`): the loads it held come back. The whole list is taken out first (a held load runs at
   * most once), then each act is asked again in the order it was asked, as an act waiting for its GPU lane's turn, so each queues
   * before the lane picks a job. Each is judged afresh at its turn (room, place, the switch); a refusal goes to the part's row. A
   * cancel, an unload or a newer load of a part, the engine's exit and the studio's stop have taken it out of the list already.
   */
  giveLoadsBack(): void;
  /** The engine process is gone: every engine part leaves memory with cause `engine-exit`. */
  engineStopped(by: 'cuda' | 'crash' | 'stop'): void;
  /**
   * The room a job's gate judges: the table's own snapshot on a reading (cached for a second), so the gate and the
   * status bar count the engine, the LLM and the other programs the same way. `inUse` are the parts the judged job uses.
   */
  room(inUse: readonly MemoryPartKey[]): Promise<RoomSnapshot>;
  /** The last three transitions of one part (its tooltip). */
  recent(key: MemoryPartKey): Transition[];
  /** The room a submit that waits is offered, for the parts of its request that are not held. Uses the last reading. */
  offerFor(keys: readonly MemoryPartKey[]): ReturnType<typeof submitOffer>;
  /** Ends the idle timer, the transition timer and the subscriptions (at shutdown). */
  stop(): void;
}

/** The ports the service runs on (`ports.ts`); `apps/server` wires them (S10). */
export interface MemoryServiceDeps {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly events: EventBus;
  readonly gpu: GpuProbe;
  readonly ram: MemoryProbe;
  /** The process table the RAM's share is read from (`ram.onartMb` is what the studio's own processes hold). */
  readonly processes: ProcessMemory;
  readonly engine: MemoryEngine;
  readonly llm: LlmResidency;
  readonly config: MemoryConfig;
  readonly demand: PartDemand;
  /** The name the studio gave a part it described before, for a part the engine holds that no choice names now (see `PartTableDeps.nameOf`). */
  readonly nameOf?: ((key: MemoryPartKey) => string | undefined) | undefined;
  /** The GPU lane's turn that every act reaching the engine waits for (`apps/server` wires `Scheduler.act`). */
  readonly turn: GpuTurn;
  /**
   * Stops the engine process (idle step 2, once no engine part is held; `apps/server` wires the supervisor). Its failure
   * is not a part's failure: the lane goes on, and does not wait for it.
   */
  readonly stopEngine: () => Promise<void>;
}

/** Replaces the chosen set in the table: the named parts are chosen; the others stop being chosen, and leave if absent. */
const chooseIn = (table: PartTable, chosen: readonly ChosenPart[]): void => {
  const keys = new Set(chosen.map((part) => part.spec.key));
  for (const part of chosen) {
    const tracked = table.upsert(part.spec, part.loadType);
    tracked.spec = part.spec;
    tracked.file = part.spec.file;
    tracked.name = part.name;
    tracked.models = [...part.models];
    tracked.device = tracked.rests ? 'cpu' : part.device;
    tracked.cpuAllowed = part.cpuAllowed === true;
    tracked.gpuKey = part.gpuKey;
    tracked.partOf = part.partOf;
    // a held part keeps the size the engine measured: the file's size would flip it back at every poll
    const held = tracked.res.state === 'loaded' || tracked.res.state === 'offloading';
    if (!(held && tracked.sizeFrom === 'memory')) {
      tracked.sizeMb = part.sizeMb;
      tracked.sizeFrom = part.sizeFrom;
    }
    tracked.auto = part.auto;
    tracked.chosen = true;
  }
  for (const part of table.all()) {
    if (!keys.has(part.key)) {
      part.chosen = false;
      table.forget(part.key);
    }
  }
};

/** The offer for the parts of a request not held yet: their sizes, judged on the table's last reading. */
const offerIn = (
  table: PartTable,
  keys: readonly MemoryPartKey[],
): ReturnType<typeof submitOffer> => {
  const missing = keys
    .map((key) => table.get(key))
    .filter((part) => part !== undefined && part.res.state !== 'loaded');
  const needMb = missing.reduce((total, part) => total + (part?.sizeMb ?? 0), 0);
  return submitOffer(needMb, table.snapshot());
};

/** The helper may be parked: loaded on the GPU, placed `auto`, no call uses it, nothing queued for it. */
const parkable = (table: PartTable, lane: Lane): boolean => {
  const helper = table.get('llm');
  const reading = table.reading()?.llm;
  return (
    helper?.res.state === 'loaded' &&
    helper.placement === 'auto' &&
    helper.use === null &&
    !lane.inFlight('llm') &&
    reading?.external === false
  );
};

/**
 * A switch turned off ends a park: at «Вручну» nothing starts by itself, so a parked helper (stopped, waiting for a
 * call) becomes plainly absent and a call no longer brings it back. It is out of memory already, so this loads and moves
 * nothing: it is the helper's unload at the lane's turn, judged there on what the table says then.
 */
const endHelperPark = (table: PartTable, lane: Lane, turn: GpuTurn, now: () => string): void => {
  const isDue = (): boolean => {
    const helper = table.get('llm');
    return helper?.parked === true && !table.autoOf(helper) && helper.use === null;
  };
  if (!isDue()) {
    return;
  }
  void turn
    .run(() => {
      const helper = table.get('llm');
      if (helper !== undefined && isDue()) {
        unloadPart({ lane, table }, helper, { to: 'none', cause: actCause('settings', now()) });
      }
      return Promise.resolve({ answer: undefined, settled: lane.drained() });
    })
    .catch(() => undefined); // CANCELLED at the studio's stop: the park stays as it was
};

/** The parts the service wires together: the table, the lane, the probe and the idle timer. */
interface Runtime {
  readonly table: PartTable;
  readonly lane: Lane;
  readonly probe: Probe;
  readonly idle: IdleTimer;
}

/**
 * Builds the runtime. The table, the lane, the idle timer and the probe depend on each other, so the closures name them and
 * they are only called after this function has returned.
 */
const buildRuntime = (deps: MemoryServiceDeps): Runtime => {
  const table: PartTable = makePartTable(deps, {
    laneStatus: () => lane.status(),
    armIdle: () => {
      idle.arm();
    },
  });
  const lane: Lane = makeLane({
    engine: deps.engine,
    llm: deps.llm,
    table,
    clock: deps.clock,
    timers: deps.timers,
    stopEngine: deps.stopEngine,
    afterItem: () => {
      probe.invalidate();
      idle.arm();
    },
    openTransition: (pending) => {
      // The probe polls in windows of 120 s while the lane is busy; each act is also timed on its own.
      const poll = (): void => {
        probe.follow(pending, poll);
      };
      poll();
    },
  });
  const probe: Probe = makeProbe({
    clock: deps.clock,
    timers: deps.timers,
    gpu: deps.gpu,
    ram: deps.ram,
    processes: deps.processes,
    engine: deps.engine,
    llm: deps.llm,
    onReading: makeReconciler(table, lane, () => deps.demand.needed()),
  });
  const idle: IdleTimer = makeIdleTimer({
    clock: deps.clock,
    timers: deps.timers,
    config: deps.config,
    demand: deps.demand,
    table,
    lane,
    turn: deps.turn,
  });
  return { table, lane, probe, idle };
};

/**
 * Parks the helper (`MemoryService.parkLlm`): the park is one item on the lane; resolves when the server is gone, false when
 * the helper was not the studio's to park.
 */
const parkHelper = async (table: PartTable, lane: Lane, cause: MemoryCause): Promise<boolean> => {
  const helper = table.get('llm');
  if (helper === undefined || !parkable(table, lane)) {
    return false;
  }
  const batch = lane.newBatch('unload');
  lane.enqueue(batch, { key: 'llm', kind: 'llm-park', to: 'ram', cause, offload: [] });
  lane.commit(batch);
  table.record(helper, { to: 'unloading', place: null, cause });
  await lane.drained();
  return helper.parked;
};

/**
 * After the last job that needs a part, parts go back to the place they were put (cause `restore`). The
 * returned function runs on every change of the demand; it waits for the GPU lane's turn (after the running job, before the
 * queued ones) and reads the engine again there, only when a placed part was freed, since the jobs may have moved parts.
 * The parts are judged at the turn, on what the table says then; the turn lasts until they are back.
 */
const makeRestorer = (
  demand: PartDemand,
  probe: Probe,
  ctx: ActContext,
  turn: GpuTurn,
): (() => Promise<void>) => {
  const { table } = ctx;
  let restoring = false;
  let lastNeeded: ReadonlySet<MemoryPartKey> = new Set();
  /** Parts freed and not yet restored: one that came while a turn ran, or one whose turn failed, waits here for the next. */
  const pending = new Set<MemoryPartKey>();
  const anyPlaced = (): boolean =>
    [...pending].some((key) => {
      const placement = table.get(key)?.placement;
      return placement === 'ram' || placement === 'vram';
    });
  const restoreTurn = async (): Promise<boolean> => {
    const freed = new Set(pending);
    pending.clear();
    try {
      await turn.run(async () => {
        probe.invalidate();
        await probe.read();
        restoreParts(ctx, freed);
        return { answer: undefined, settled: ctx.lane.drained() };
      });
      return true;
    } catch {
      // a reading that failed or a studio that stopped leaves the parts where they are: they stay pending for the next change of demand
      for (const key of freed) {
        pending.add(key);
      }
      return false;
    }
  };
  return async () => {
    const needed = demand.needed();
    for (const key of lastNeeded) {
      if (!needed.has(key)) {
        pending.add(key);
      }
    }
    lastNeeded = new Set(needed);
    if (restoring) {
      return; // the running turn's loop below picks up what was added
    }
    restoring = true;
    try {
      while (anyPlaced() && (await restoreTurn())) {
        // once more while parts were freed during the turn
      }
      if (!anyPlaced()) {
        pending.clear(); // a part with no placement has nothing to go back to
      }
    } finally {
      restoring = false;
    }
  };
};

/**
 * The service's loads and unloads: judged and queued now on a fresh reading (`load`, `unload`), and the same at the GPU lane's
 * turn for the user and the agents (`loadAtTurn`, `unloadAtTurn`).
 */
const makeActs = (
  ctx: ActContext,
  probe: Probe,
  turn: GpuTurn,
): Pick<
  MemoryService,
  'load' | 'unload' | 'loadAtTurn' | 'unloadAtTurn' | 'releaseOldSetup' | 'giveLoadsBack'
> => {
  const { lane } = ctx;
  const load: MemoryService['load'] = async (request) => {
    lane.held.drop(request.keys, request.cause); // a newer load of a part takes it off the acts a pause holds
    const begun = lane.held.begun();
    probe.invalidate();
    await probe.read();
    if (lane.held.begun() !== begun) {
      // a pause took the loads off while the GPU was read: nothing is queued, so it would not be seen by that take-off
      const held = holdOvertaken(lane.held, request);
      if (held !== undefined) {
        return held;
      }
    }
    return planLoad(ctx, request);
  };
  const unload: MemoryService['unload'] = (request) =>
    Promise.resolve().then(() => {
      lane.held.drop(request.keys, request.cause); // an unload of a part takes it off the acts a pause holds
      return planUnload(ctx, request);
    });
  const atTurn = makeTurnActs({ table: ctx.table, lane, turn, load, unload });
  return {
    load,
    unload,
    loadAtTurn: atTurn.load,
    unloadAtTurn: atTurn.unload,
    releaseOldSetup: (request) => planSwitchRelease(ctx, request),
    giveLoadsBack: () => {
      for (const request of lane.held.take()) {
        // asked again, never awaited: a refusal is on the part's row; the only throw is a part the table no longer knows
        void atTurn.giveBack(request).catch(() => undefined);
      }
    },
  };
};

/**
 * The memory service: the chosen and held parts, the room judgement of each load, the lane of acts (one at a
 * time, in order), the idle steps and the transition ring. Engine and LLM calls go through the lane; readings arrive
 * through the probe. Every change is written with its cause.
 */
export const makeMemoryService = (deps: MemoryServiceDeps): MemoryService => {
  const { table, lane, probe, idle } = buildRuntime(deps);
  const actContext: ActContext = {
    table,
    lane,
    needed: () => deps.demand.needed(),
    now: () => deps.clock.now().toISOString(),
  };
  const modes = makeModeFollower(table);
  // a switch's flip or a place's change: held parts take their group's new placement, nothing moves
  const offConfig = deps.config.onChange(() => {
    modes.follow();
    endHelperPark(table, lane, deps.turn, actContext.now);
    idle.arm();
  });
  const restore = makeRestorer(deps.demand, probe, actContext, deps.turn);
  const offDemand = deps.demand.onChange(() => {
    idle.queueChanged(); // a job that ran on a bare engine starts its idle-out over
    void restore();
  });
  return {
    ...actsOnRows(table, lane, makeActs(actContext, probe, deps.turn)),
    choose: (parts) => {
      chooseIn(table, parts);
      modes.seed();
      idle.arm();
    },
    setUse: (key, use) => {
      const part = table.get(key);
      if (part !== undefined) {
        part.use = use;
        part.lastUseMs = deps.clock.now().getTime();
        idle.arm();
      }
    },
    setEngine: (engine) => {
      table.setEngine(engine);
      idle.arm(); // an engine that came up bare, or one that stopped, starts or ends its idle-out clock
    },
    setInstall: table.setInstall,
    status: async (options) => {
      if (options?.fresh === true) {
        probe.invalidate();
      }
      await probe.read();
      modes.seed();
      return table.status();
    },
    knows: (key) => table.get(key) !== undefined,
    parkLlm: (cause) => parkHelper(table, lane, cause),
    ...makeLlmRoom(probe, actContext),
    takeLoadsOff: () => lane.takeLoadsOff(actCause('pause', deps.clock.now().toISOString())),
    engineStopped: (by) => {
      engineExit(actContext, by, deps.clock.now().toISOString());
    },
    room: async (inUse) => {
      await probe.read();
      const snapshot = table.snapshot();
      return {
        ...snapshot,
        ours: snapshot.ours.map((part) => ({ ...part, inUse: inUse.includes(part.key) })),
      };
    },
    recent: (key) => table.recent(key),
    offerFor: (keys) => offerIn(table, keys),
    stop: () => {
      lane.held.forget(); // the studio is stopping: nothing a pause held comes back
      offConfig();
      offDemand();
      idle.stop();
      probe.stop();
    },
  };
};
