/**
 * What a `memory.*` target names: a model (with its role), a part, the LLM,
 * a post-processing procedure, «chosen» and «all». A load first checks the model's files and its engine; an unload
 * only names what the service knows. Pure over the parts and the probes it is given.
 */
import { AppError, DOOR_REFUSAL, resolveModelFiles } from '@onart/contracts';
import {
  assertEngineInUse,
  conflictRefusal,
  procedureAdapter,
  refuseMissingModelFiles,
} from '@onart/core';

import type { EngineSetup } from './engines.ts';
import type { PartBuilders } from './memory-parts.ts';
import type { AdapterRegistry, MissingFiles } from '@onart/core';
import type {
  MemoryLoadInput,
  MemoryPartKey,
  ModelId,
  ModelMemory,
  EnginePostProcessKind,
} from '@onart/contracts';

/** What the target reader is built from. */
interface TargetDeps {
  adapters: AdapterRegistry;
  setup: EngineSetup;
  parts: PartBuilders;
  missingFiles: MissingFiles;
  chosenVariants: (model: ModelId) => Readonly<Record<string, string>>;
  /** The keys of a procedure asked for before (`{ postprocess }`). */
  postKeys: (kind: EnginePostProcessKind) => MemoryPartKey[];
}

/** The target reader: keys of a target, and the model-files check of a load. */
export interface Targets {
  /**
   * The keys one target names. A load (`forLoad`) checks the engine first; «chosen» means every chosen part not held on a
   * load and every part in memory, or parked, on an unload. `reading` is the service's last one.
   */
  keysOf(
    target: MemoryLoadInput['targets'][number],
    reading: ModelMemory,
    forLoad: boolean,
  ): MemoryPartKey[];
  /**
   * The checks of a model's load before anything is queued: its engine is in use, then its chosen files are on disk.
   * The refusal is the one `generate.submit` gives.
   */
  guardModel(model: ModelId): Promise<void>;
  /**
   * The same for a procedure's load: the engine it runs on is in use (that of `model`, else of the first adapter, as its parts
   * are noted), then its own model file is on disk when that engine loads weights. A local procedure and an engine that does not
   * use the GPU have none.
   */
  guardProcedure(kind: EnginePostProcessKind, model: ModelId | undefined): Promise<void>;
}

/** The model's engine checks of a load: an unknown model is `NOT_FOUND`, a suspended engine `ENGINE_UNAVAILABLE`. */
const checkEngine = ({ adapters, setup }: TargetDeps, model: ModelId): void => {
  const adapter = adapters.get(model);
  if (adapter === undefined) {
    throw new AppError('NOT_FOUND', `No model ${model}`, { details: { model } });
  }
  if (adapter.manifest.remote !== undefined) {
    throw conflictRefusal(
      DOOR_REFUSAL.remoteModel,
      `${adapter.manifest.label} runs on a provider's server: there is nothing of it to load here`,
      { model },
    );
  }
  assertEngineInUse(setup.registry.get(adapter.manifest.engine), { model });
};

/**
 * The chosen parts of a model, less those of other roles when the target names one. The roles are open (a new loader brings
 * its own), so a role the model has no part of is refused here, naming the roles it has.
 * @throws {AppError} `INVALID_INPUT` (`details.reason` `no-such-role`) for a role the model has no part of.
 */
const partsOfRole = (
  deps: TargetDeps,
  target: { readonly model: ModelId; readonly role?: string | undefined },
) => {
  const chosen = deps.parts.chosenOf(target.model);
  if (target.role === undefined) {
    return chosen;
  }
  const own = chosen.filter((part) => part.spec.role === target.role);
  if (own.length === 0) {
    const roles = [...new Set(chosen.map((part) => part.spec.role))];
    throw new AppError(
      'INVALID_INPUT',
      `${target.model} has no part with the role ${target.role}; its roles: ${roles.join(', ')}`,
      { details: { reason: 'no-such-role', model: target.model, role: target.role, roles } },
    );
  }
  return own;
};

/** Builds the target reader over the parts and the probes (see `Targets`). */
export const makeTargets = (deps: TargetDeps): Targets => {
  const { adapters, missingFiles } = deps;
  return {
    keysOf: (target, reading, forLoad) => {
      if ('model' in target) {
        if (forLoad) checkEngine(deps, target.model);
        return partsOfRole(deps, target).map((part) => part.spec.key);
      }
      if ('part' in target) return [target.part];
      if ('llm' in target) return ['llm'];
      if ('postprocess' in target) return deps.postKeys(target.postprocess);
      return reading.parts
        .filter((part) =>
          forLoad ? part.chosen && part.state === 'absent' : part.state !== 'absent' || part.parked,
        )
        .map((part) => part.key);
    },
    guardModel: async (model) => {
      checkEngine(deps, model);
      const adapter = adapters.get(model);
      // A manifest without sources has no files to check (the engine names what it loads).
      const files = adapter && resolveModelFiles(adapter.manifest, deps.chosenVariants(model));
      await refuseMissingModelFiles(missingFiles, model, files ?? {});
    },
    guardProcedure: async (kind, model) => {
      const adapter = procedureAdapter(adapters, model);
      const entry = adapter && deps.setup.registry.get(adapter.manifest.engine);
      assertEngineInUse(entry, { postprocess: kind });
      if (entry?.usesGpu === true) await refuseMissingModelFiles(missingFiles, kind, {});
    },
  };
};
