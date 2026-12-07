import {
  applyProfile,
  baseProfileOf,
  BUILT_IN_PROFILE_NAMES,
  knobsRefusedBy,
  profileDifferences,
  SavedProfileSchema,
} from '@onart/contracts';

import { loraSpec, paramSpecs } from './run-input.ts';
import { ask } from './studio-call.ts';

import type { RunFlags } from './run-flags.ts';
import type { StudioContext } from './studio-call.ts';
import type { KnobValues, ModelInfo, SavedProfile } from '@onart/contracts';

/** The knobs of a saved profile its model no longer takes. */
const staleKnobs = (params: KnobValues | undefined, info: ModelInfo): KnobValues => {
  const refused = new Set(knobsRefusedBy(info, params));
  return Object.fromEntries(Object.entries(params ?? {}).filter(([name]) => refused.has(name)));
};

/**
 * The options a saved profile of the user stands for: what the panel sets for it (`applyProfile`, filtered by what the
 * model offers) as a request — the built-in profile it is based on, the Size when it is not that profile's (`size`; a profile holds
 * no ratio and no exact size), only the values
 * that differ from that profile (steps, cfg with or without a negative prompt, a sampler or scheduler other than the model's
 * first) and LoRAs; the number of seeds is the request's own.
 */
export function savedProfileFlags(
  saved: SavedProfile,
  info: ModelInfo,
  withNegative: boolean,
): RunFlags {
  const base = baseProfileOf(saved.values, info);
  if (base === undefined) {
    return {};
  }
  const applied = applyProfile(saved.values, base, info, withNegative);
  const { params, ...differences } = profileDifferences(applied, base, info, withNegative);
  return {
    profile: base.name,
    ...(applied.sizeBase === undefined ? {} : { size: applied.sizeBase }),
    ...differences,
    // a knob the model no longer takes goes along, so the studio leaves it out with its warning
    param: paramSpecs({ ...staleKnobs(saved.values.params, info), ...params }),
    lora:
      applied.loras === undefined || applied.loras.length === 0
        ? undefined
        : applied.loras.map(loraSpec),
  };
}

/**
 * Whether `name` is a profile of the model itself: a built-in one (`sketch`, `standard`, `detail`) or one of its own (`turbo`).
 * Those come before the user's saved profiles: a saved profile of the same name is not used.
 */
export const isModelProfile = (name: string, info: ModelInfo | undefined): boolean =>
  (BUILT_IN_PROFILE_NAMES as readonly string[]).includes(name) ||
  (info?.profiles.some((profile) => profile.name === name) ?? false);

/** The first of `saved` called `name`: letter case and outer spaces are forgiving. */
export const findByName = <T extends { readonly name: string }>(
  saved: readonly T[],
  name: string,
): T | undefined => {
  const wanted = name.trim().toLowerCase();
  return saved.find((one) => one.name.trim().toLowerCase() === wanted);
};

/**
 * The saved profile of the user called `name` for `model` (letter case and outer spaces are forgiving), or undefined: the name
 * is then a profile of the model's own (`turbo`) and goes to the studio as it is.
 */
export async function findSavedProfile(
  ctx: StudioContext,
  model: string,
  name: string,
): Promise<SavedProfile | undefined> {
  const saved = await ask(ctx, 'profiles.list', SavedProfileSchema.array(), (client, options) =>
    client.profiles.list({ model }, options),
  );
  return findByName(saved, name);
}
