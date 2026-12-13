/**
 * What a procedure's parts (an upscale, a cut-out, a restore) are made of: the helper model they are over, the part the engine names for
 * it, and each part's catalog name and size. The part builders (`memory-parts.ts`) put them on a row.
 */
import { HELPER_KINDS_WITHOUT_DEFAULT } from '@onart/contracts';
import { kindOfTarget } from '@onart/core';

import { pickedHelperOf } from './helper-picks.ts';
import { catalogRoots } from './model-roots.ts';
import { helpersSettingsOf } from './settings-helpers.ts';

import type { ChosenPart, Engine, EnginePart } from '@onart/core';
import type { ChosenRestorer, PartBuilderDeps, RunningHelper } from './memory-parts.ts';

/** A post-processing job as the engine names its parts (`Engine.postProcess`'s job). */
export type EnginePostJob = Parameters<Engine['postProcess']>[0];

/** One MiB in bytes: the unit of every size the memory keeps. */
export const MIB = 1024 * 1024;

/**
 * The helper model a held procedure's part is over: the settings' pick (a pick no root holds reads as the default, whose graph names no
 * helper, as a press does); with nothing picked, the model a press would run: the studio's own model of the kind while it is installed,
 * and for a restorer, which has no default, the one a press chose; with none known there is none.
 */
export const heldHelperOf = (deps: PartBuilderDeps, held: string): ChosenRestorer | undefined => {
  const config = deps.settings.config();
  const helperKind = kindOfTarget(held);
  const picked =
    helperKind === undefined
      ? undefined
      : pickedHelperOf(helperKind, helpersSettingsOf(config), () => catalogRoots(config));
  if (picked !== undefined || helperKind === undefined) {
    return picked;
  }
  return HELPER_KINDS_WITHOUT_DEFAULT.includes(helperKind)
    ? deps.restorer()
    : deps.running(helperKind)?.chosen;
};

/**
 * The parts the engine names for the probe `job`. A restore with no restorer known names none: an engine that builds a real graph refuses a
 * job with no model (so there is nothing to hold), and one that loads no weights (the stub) holds its stand-in.
 */
export const probedParts = (
  entry: { readonly engine: Pick<Engine, 'parts'> } | undefined,
  job: EnginePostJob,
  optional: boolean,
): readonly EnginePart[] => {
  try {
    return entry?.engine.parts?.(job) ?? [];
  } catch (error) {
    if (optional) {
      return [];
    }
    throw error;
  }
};

/** A file name as the engine's parts and the catalog's rows compare it: `/` between its segments, case folded. */
const sameFile = (a: string | undefined, b: string): boolean =>
  a?.replaceAll('\\', '/').toLowerCase() === b.replaceAll('\\', '/').toLowerCase();

/**
 * A helper's companion files (SeedVR2's VAE beside its diffusion model) stand in its row: each part whose file is one of the pick's
 * companions is `partOf` the part of its primary file. Nothing is marked with no pick, a pick of one file, or no part of its primary file.
 */
export const companionMarkOf = (
  pick: ChosenRestorer | undefined,
  parts: readonly EnginePart[],
): ((spec: EnginePart) => Pick<ChosenPart, 'partOf'>) => {
  const primary =
    pick === undefined ? undefined : parts.find((spec) => sameFile(spec.file, pick.helper.file));
  const companions = Object.values(pick?.helper.companions ?? {}).map((one) => one.file);
  return (spec) =>
    primary !== undefined &&
    spec.key !== primary.key &&
    companions.some((file) => sameFile(spec.file, file))
      ? { partOf: primary.key }
      : {};
};

/** The files whose sizes a procedure's parts read: the pick's own, or the kind's default file as the catalog's row of it says. */
const filesOf = (
  pick: ChosenRestorer | undefined,
  running: RunningHelper | undefined,
): readonly { file: string; bytes: number }[] => {
  if (pick === undefined) {
    return running?.defaultFile === undefined ? [] : [running.defaultFile];
  }
  return pick.files ?? [{ file: pick.helper.file, bytes: pick.bytes ?? 0 }];
};

/** What `procedureFactsOf` reads: the model the procedure runs and where its facts come from. */
interface ProcedureModel {
  /** The helper the parts were probed with (the job's own, the pick, or the crown a press would run); none: the default graph. */
  readonly pick: ChosenRestorer | undefined;
  /** The helper a job carries, when this reading is a job's (it names itself). */
  readonly carried: ChosenRestorer | undefined;
  /** The model the catalog says the kind would run now. */
  readonly running: RunningHelper | undefined;
  /** The parts the engine named for it. */
  readonly parts: readonly EnginePart[];
}

/**
 * The name and the weight of each of a procedure's parts. The weight is its file's: the default's pinned size, or the picked file's own,
 * and for a model of several files each part is sized from its own file among them; a part of the graph that is none of them has none
 * known. The model's catalog name stands for the part that loads its (primary) file, or the one part of the default graph; a job's own
 * helper carries its name, and another file of a model of several files keeps its file's name.
 */
export const procedureFactsOf = ({ pick, carried, running, parts }: ProcedureModel) => {
  const files = filesOf(pick, running);
  const modelName = carried === undefined ? running?.name : carried.helper.name;
  return (spec: EnginePart): Pick<ChosenPart, 'name' | 'sizeMb' | 'sizeFrom'> => {
    const own =
      spec.file === undefined
        ? files[0]
        : files.find((one) => one.file === spec.file?.replaceAll('\\', '/'));
    const sized = own !== undefined && (pick === undefined || pick.bytes !== undefined);
    // a loader that names no file (our cut-out node holds its model by mode) is the one part of its model; else the part of the picked file
    const namesModel =
      pick === undefined || spec.file === undefined
        ? parts.length === 1
        : sameFile(spec.file, pick.helper.file);
    return {
      name: (namesModel ? modelName : undefined) ?? spec.file ?? spec.class,
      ...(sized
        ? { sizeMb: Math.ceil(own.bytes / MIB), sizeFrom: 'file' as const }
        : { sizeMb: null, sizeFrom: 'estimate' as const }),
    };
  };
};
