/**
 * The memory's acts: `memory.load` and `memory.unload` over the service's
 * lane and the `system.load` / `system.free` aliases over them. «Вивантажити все» unloads every part and leaves the engine
 * process running: it stops by its own button, or by itself once it has held nothing for the idle-out time.
 * Each act names its cause from who asked (`actCause`).
 */
import { AppError } from '@onart/contracts';
import { actCause } from '@onart/core';

import type { MemoryBridge } from './memory-bridge.ts';
import type { Targets } from './memory-targets.ts';
import type { Clock, LlmRuntime, MemoryService } from '@onart/core';
import type {
  LlmServerStatus,
  MemoryActResult,
  MemoryCause,
  MemoryLoadInput,
  MemoryPartKey,
  MemoryPlacement,
  MemoryUnloadInput,
  ModelId,
  ModelMemory,
  Side,
} from '@onart/contracts';

/**
 * Runs `run` with `models` held in the table: a status poll of the window meanwhile does not forget their parts, which would
 * fail the act `unknown-part` (`memory-side`'s `submitting`).
 */
export type Holding = <T>(models: readonly ModelId[], run: () => Promise<T>) => Promise<T>;

/** What the acts are built from: the service, the targets and the chosen set (`choose`). */
interface ActDeps {
  service: MemoryService;
  bridge: MemoryBridge;
  targets: Targets;
  clock: Clock;
  /** A fresh reading (the chosen set and the parts in use brought up to date first; `memory-side`). */
  refresh: () => Promise<ModelMemory>;
  /** The model a part was noted or chosen for: what `system.free` names for a held part the chosen set does not name. */
  modelOfKey: (key: MemoryPartKey) => ModelId | undefined;
  /** The models the actor's side's panel named (`memory.status`) and the loads named since: a load adds its model there. */
  chosenOf: (actor: Actor) => Set<ModelId>;
  /** Replaces the chosen set with what the models, the procedures and the LLM name now. */
  choose: () => void;
  /** Holds the models a load names from before its choice until it is queued on the lane. */
  holding: Holding;
  /** Where the helper's server stands (`restartHelper` answers it, and looks at its source first). */
  llm: Pick<LlmRuntime, 'status'>;
}

/** Who asks for a memory act: the user (the SPA) or an agent by its name (the cause of the change). */
export interface Actor {
  readonly kind: 'user' | 'agent';
  readonly by?: string;
  /** The side the user's window shows; absent is the normal side, and always an agent's. */
  readonly side?: Side;
}

/** The acts the routes call (`memory.load | unload`, `system.load | free`). */
export interface Acts {
  readonly load: (input: MemoryLoadInput, actor: Actor) => Promise<MemoryActResult>;
  readonly unload: (input: MemoryUnloadInput, actor: Actor) => Promise<MemoryActResult>;
  readonly loadModel: (model: ModelId, actor: Actor) => Promise<{ loaded: ModelId }>;
  readonly freeModels: (actor: Actor) => Promise<readonly ModelId[]>;
  /**
   * `llm.restart`: starts the helper's server afresh as a load of the memory's `llm` part, so its row shows the
   * start and «Скасувати» (`memory.cancel`) reaches it. `CONFLICT` with an external source, `GPU_BUSY` when there is no room;
   * answers the server's status at once (the start goes on in the lane). A studio with no model has nothing to restart.
   */
  readonly restartHelper: (actor: Actor) => Promise<LlmServerStatus>;
}

/** The cause of an act: the user's, or the agent's by name. */
const causeOf = (clock: Clock, actor: Actor): MemoryCause =>
  actCause(actor.kind, clock.now().toISOString(), actor.by);

/** A refused act as the error its caller gets: no room is `GPU_BUSY`, a part in use is `CONFLICT` (the reason in details). */
const throwIfRefused = (result: MemoryActResult): void => {
  const refused = result.refused[0];
  if (refused === undefined) return;
  const noRoom = refused.code === 'NO_ROOM';
  throw new AppError(noRoom ? 'GPU_BUSY' : 'CONFLICT', refused.message, {
    details: { reason: noRoom ? 'no-room' : 'in-use', room: refused.room, key: refused.key },
  });
};

/** `Acts.restartHelper`: the helper's start is a `restart` load of the `llm` part, judged and queued like any other. */
const restartHelper = async (deps: ActDeps, actor: Actor): Promise<LlmServerStatus> => {
  const before = deps.llm.status();
  if (before.state === 'no-model') {
    return before;
  }
  await deps.refresh();
  const result = await deps.service.load({
    keys: ['llm'],
    cause: causeOf(deps.clock, actor),
    restart: true,
  });
  throwIfRefused(result);
  return deps.llm.status();
};

/** Builds the acts over the service (see the module comment). `memory.load` places each part by its group's mode unless the caller names a placement. */
export const makeActs = (deps: ActDeps): Acts => {
  const { service, bridge, targets, clock, refresh, modelOfKey } = deps;

  // the engine takes one prompt at a time: the service puts an act on the GPU lane's turn
  // without `to` each part follows its group's mode: `auto` at «Автоматично», else its fixed place
  const loadOnLane = (keys: MemoryPartKey[], to: MemoryPlacement | undefined, cause: MemoryCause) =>
    service.loadAtTurn({ keys, cause, ...(to === undefined ? {} : { to }) });

  const load = (input: MemoryLoadInput, actor: Actor): Promise<MemoryActResult> => {
    const models = input.targets.flatMap((target) => ('model' in target ? [target.model] : []));
    // a status poll of the window while the reading is awaited would clear a model it did not choose, and the table forgets its absent parts
    const chosenModels = deps.chosenOf(actor);
    return deps.holding(models, async () => {
      for (const target of input.targets) {
        if ('model' in target) {
          await targets.guardModel(target.model);
          chosenModels.add(target.model);
        } else if ('postprocess' in target) {
          await targets.guardProcedure(target.postprocess, chosenModels.values().next().value);
        }
      }
      deps.choose();
      const reading = await refresh();
      const keys = [
        ...new Set(input.targets.flatMap((target) => targets.keysOf(target, reading, true))),
      ];
      return loadOnLane(keys, input.to, causeOf(clock, actor));
    });
  };

  const unload = async (input: MemoryUnloadInput, actor: Actor): Promise<MemoryActResult> => {
    const reading = await refresh();
    const named = input.targets === 'all' ? [{ chosen: true as const }] : input.targets;
    const to = input.to ?? 'none';
    const keys = [...new Set(named.flatMap((target) => targets.keysOf(target, reading, false)))];
    const cause = causeOf(clock, actor);
    // `to: 'ram'` is the old «Перемістити в RAM», kept for older clients: it is a load placed `ram`
    const result =
      to === 'ram'
        ? await loadOnLane(keys, 'ram', cause)
        : await service.unloadAtTurn({ keys, to: 'none', cause });
    return result;
  };

  const loadModel = async (model: ModelId, actor: Actor): Promise<{ loaded: ModelId }> => {
    const result = await load({ targets: [{ model }] }, actor);
    throwIfRefused(result);
    await bridge.settle(result.started, 'loaded');
    return { loaded: model };
  };

  /** `system.free`: unloads every engine part that is loaded; a part in use refuses the whole call (`CONFLICT`). */
  const freeModels = async (actor: Actor): Promise<readonly ModelId[]> => {
    const reading = await refresh();
    const engineParts = reading.parts.filter(
      (part) => part.role !== 'llm' && part.state === 'loaded',
    );
    const result = await unload(
      { targets: engineParts.map((part) => ({ part: part.key })), to: 'none' },
      actor,
    );
    throwIfRefused(result);
    const named = engineParts.flatMap((part) => {
      const model = modelOfKey(part.key);
      return part.models.length > 0 ? part.models : model === undefined ? [] : [model];
    });
    return [...new Set(named)];
  };

  return {
    load,
    unload,
    loadModel,
    freeModels,
    restartHelper: (actor) => restartHelper(deps, actor),
  };
};
