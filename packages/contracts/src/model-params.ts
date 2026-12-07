import { z } from 'zod';

import {
  KnobNameSchema,
  KnobValueSchema,
  KnobValuesSchema,
  knobRefusal,
  knobsTaken,
} from './knob.ts';
import { advancedBounds, CfgSchema, ModelIdSchema, ProfileNameSchema } from './manifest.ts';
import { largestAreaSide } from './size-at-area.ts';

import type { KnobValues } from './knob.ts';
import type { Manifest } from './manifest.ts';

// A model's own parameters: the user's departures from the manifest's recommended values, stored as
// `models.params` in the settings. `applyModelParams` makes the *effective* manifest every consumer reads; `modelParamIssues`
// is the server's check before a value is stored; `recommendedParams` is what the card shows as the notch of each slider.

/** The steps and long side of one built-in profile. */
const ProfileParamsSchema = z.strictObject({
  steps: z.int().positive().optional(),
  longSide: z.int().positive().optional(),
});

/**
 * The values of a model the user may change: the sampler settings shared by every profile (`cfg`, `sampler`, `scheduler`) and,
 * per profile, `steps` and `longSide`. Every key is optional: stored settings hold only departures, `recommendedParams` fills all.
 */
export const ModelParamsSchema = z.strictObject({
  cfg: CfgSchema.optional(),
  sampler: z.string().min(1).optional(),
  scheduler: z.string().min(1).optional(),
  /** The model's own knobs, by name, over the graph's own value. */
  params: KnobValuesSchema.optional(),
  profiles: z.record(ProfileNameSchema, ProfileParamsSchema).optional(),
});
/** The values of a model the user may change. */
export type ModelParams = z.infer<typeof ModelParamsSchema>;

/**
 * A change of a model's parameters (the `settings.set` patch, key `models.params`): the same keys as {@link ModelParamsSchema},
 * each also `null` to remove that value (back to the recommendation). A profile set to `null` removes both of its values.
 */
export const ModelParamsPatchSchema = z.strictObject({
  cfg: CfgSchema.nullable().optional(),
  sampler: z.string().min(1).nullable().optional(),
  scheduler: z.string().min(1).nullable().optional(),
  params: z.record(KnobNameSchema, KnobValueSchema.nullable()).optional(),
  profiles: z
    .record(
      ProfileNameSchema,
      z
        .strictObject({
          steps: z.int().positive().nullable().optional(),
          longSide: z.int().positive().nullable().optional(),
        })
        .nullable(),
    )
    .optional(),
});
/** A change of a model's parameters. */
export type ModelParamsPatch = z.input<typeof ModelParamsPatchSchema>;

/** Why a value of {@link ModelParams} is refused. */
export const MODEL_PARAM_REASONS = ['range', 'not-offered', 'unknown-profile'] as const;
/** Why a value of a model's parameters is refused. */
export const ModelParamReasonSchema = z.enum(MODEL_PARAM_REASONS);
/** Why a value of a model's parameters is refused. */
export type ModelParamReason = z.infer<typeof ModelParamReasonSchema>;

/**
 * The typed `details` of the `INVALID_INPUT` `settings.set` answers for a refused `models.params` value: the `model`, the `field`
 * (`cfg`, `sampler`, `scheduler`, `profiles.<name>`, `profiles.<name>.steps`, `profiles.<name>.longSide`) and, when known, why.
 */
export const ModelParamsRefusalSchema = z.object({
  key: z.literal('models.params'),
  model: ModelIdSchema,
  field: z.string().min(1),
  reason: ModelParamReasonSchema.optional(),
});
/** The details of a refused `models.params` value. */
export type ModelParamsRefusal = z.infer<typeof ModelParamsRefusalSchema>;

/** One refused value of a model's parameters. */
export interface ModelParamIssue {
  /** `cfg`, `sampler`, `scheduler`, `profiles.<name>`, `profiles.<name>.steps` or `profiles.<name>.longSide`. */
  readonly field: string;
  readonly reason: ModelParamReason;
  readonly message: string;
}

/** Whether `value` is one a model with the declared `range` takes for `key` (`advancedBounds`, the rule of the request check too); no range, no check. */
const inRange = (
  key: 'steps' | 'cfg',
  value: number,
  range: readonly [number, number, ...number[]] | undefined,
): boolean => {
  if (range === undefined) {
    return true;
  }
  const bounds = advancedBounds(key, range);
  return value >= bounds.min && value <= bounds.max;
};

/**
 * A `sampler` or `scheduler` is refused unless it is on the manifest's `advanced` list; a manifest with no list offers its own default
 * and no other.
 */
function listIssue(
  field: 'sampler' | 'scheduler',
  value: string | undefined,
  manifest: Pick<Manifest, 'advanced' | 'defaults'>,
): ModelParamIssue[] {
  const offered = manifest.advanced?.[field] ?? [manifest.defaults[field] ?? ''];
  if (value === undefined || offered.includes(value)) {
    return [];
  }
  return [
    { field, reason: 'not-offered', message: `${field} ${value} is not one the model offers` },
  ];
}

/**
 * The range a model takes steps in: the one its manifest declares, else the span of its profiles' own steps (the slider the page draws
 * for it). `advancedBounds` then reads it as everywhere else: a span with one value is fixed, any other reaches the engine's bound.
 */
function stepsRange(
  manifest: Pick<Manifest, 'advanced' | 'defaults' | 'profiles'>,
): readonly [number, number, ...number[]] | undefined {
  const declared = manifest.advanced?.steps;
  if (declared !== undefined) {
    return declared;
  }
  const own = Object.values(manifest.profiles).map(
    (profile) => profile.steps ?? manifest.defaults.steps,
  );
  return own.length === 0 ? undefined : [Math.min(...own), Math.max(...own)];
}

/** The values of a profile the model's ranges judge. */
export const PROFILE_RANGE_FIELDS = ['steps', 'cfg', 'cfgWithNegative', 'longSide'] as const;
/** One value of a profile the model's ranges judge. */
export type ProfileRangeField = (typeof PROFILE_RANGE_FIELDS)[number];

/** The typed `details` of the `INVALID_INPUT` that `profiles.save` and `profiles.update` answer for a value outside the model's range. */
export const ProfileRangeRefusalSchema = z.object({
  key: z.literal('profiles'),
  model: ModelIdSchema,
  field: z.enum(PROFILE_RANGE_FIELDS),
  reason: z.literal('range'),
});
/** The details of a profile value refused for its range. */
export type ProfileRangeRefusal = z.infer<typeof ProfileRangeRefusalSchema>;

/**
 * The values of a profile that lie outside what `manifest` takes, in the order of {@link PROFILE_RANGE_FIELDS} (empty = fine; pure): `steps` by
 * `advancedBounds` of the declared steps range (else the span of the profiles' steps), `cfg` and `cfgWithNegative` by that of `advanced.cfg`
 * (none declared, none checked) and `longSide` (an area side) from `minSide` to the largest area side of `limits` — the rule of the request check, so a saved profile never holds a
 * value a run with it would be refused for.
 */
export function profileRangeIssues(
  manifest: Pick<Manifest, 'advanced' | 'defaults' | 'limits' | 'profiles'>,
  values: Readonly<Partial<Record<ProfileRangeField, number | undefined>>>,
): { field: ProfileRangeField; message: string }[] {
  const { limits } = manifest;
  const outside = (field: ProfileRangeField, value: number): boolean => {
    if (field === 'longSide') {
      return limits !== undefined && (value < limits.minSide || value > largestAreaSide(limits));
    }
    return !inRange(
      field === 'steps' ? 'steps' : 'cfg',
      value,
      field === 'steps' ? stepsRange(manifest) : manifest.advanced?.cfg,
    );
  };
  return PROFILE_RANGE_FIELDS.flatMap((field) => {
    const value = values[field];
    return value !== undefined && outside(field, value)
      ? [{ field, message: `${field} ${String(value)} is outside the model's range` }]
      : [];
  });
}

/** The steps and long side of one profile against the model's ranges. */
function profileIssues(
  manifest: Pick<Manifest, 'advanced' | 'defaults' | 'limits' | 'profiles'>,
  name: string,
  values: { steps?: number | undefined; longSide?: number | undefined },
): ModelParamIssue[] {
  return profileRangeIssues(manifest, { steps: values.steps, longSide: values.longSide }).map(
    ({ field, message }) => ({ field: `profiles.${name}.${field}`, reason: 'range', message }),
  );
}

/** The knob values against the model's knobs: a name it has none for is `not-offered`, a value past its bound or off its kind is `range`. */
function knobIssues(
  knobs: Manifest['knobs'],
  params: NonNullable<ModelParams['params']>,
): ModelParamIssue[] {
  return Object.entries(params).flatMap(([name, value]): ModelParamIssue[] => {
    const field = `params.${name}`;
    const knob = knobs?.[name];
    if (knob === undefined) {
      return [{ field, reason: 'not-offered', message: `The model has no knob ${name}` }];
    }
    const refusal = knobRefusal(knob, value);
    if (refusal === undefined) {
      return [];
    }
    return [
      {
        field,
        reason: refusal === 'option' ? 'not-offered' : 'range',
        message: `${name} ${String(value)} is not one the model's knob takes`,
      },
    ];
  });
}

/**
 * What is wrong with `params` for `manifest`, one issue per refused value (empty = fine; pure): `cfg` and each profile's `steps` by `advancedBounds` of
 * `advanced.cfg` / `advanced.steps` when the manifest has them, `sampler` and `scheduler` on the manifest's `advanced` lists (a
 * model that lists none offers only its default), `longSide` inside `limits` (any whole value), only profiles the
 * manifest declares, and each knob value inside what its knob takes.
 */
export function modelParamIssues(
  manifest: Pick<Manifest, 'advanced' | 'defaults' | 'knobs' | 'limits' | 'profiles'>,
  params: ModelParams,
): ModelParamIssue[] {
  const issues: ModelParamIssue[] = [];
  if (params.cfg !== undefined && !inRange('cfg', params.cfg, manifest.advanced?.cfg)) {
    issues.push({
      field: 'cfg',
      reason: 'range',
      message: `cfg ${String(params.cfg)} is outside the model's range`,
    });
  }
  issues.push(
    ...listIssue('sampler', params.sampler, manifest),
    ...listIssue('scheduler', params.scheduler, manifest),
    ...knobIssues(manifest.knobs, params.params ?? {}),
  );
  for (const [name, values] of Object.entries(params.profiles ?? {})) {
    if (!(name in manifest.profiles)) {
      issues.push({
        field: `profiles.${name}`,
        reason: 'unknown-profile',
        message: `The model has no profile ${name}`,
      });
    } else {
      issues.push(...profileIssues(manifest, name, values));
    }
  }
  return issues;
}

/** The profiles of `manifest` with the `steps` and `longSide` of `params` laid over the ones it declares. */
function profilesWith(manifest: Manifest, params: ModelParams): Manifest['profiles'] {
  const profiles = { ...manifest.profiles };
  for (const [name, values] of Object.entries(params.profiles ?? {})) {
    const profile = profiles[name];
    if (profile !== undefined) {
      profiles[name] = {
        ...profile,
        ...(values.steps === undefined ? {} : { steps: values.steps }),
        ...(values.longSide === undefined ? {} : { longSide: values.longSide }),
      };
    }
  }
  return profiles;
}

const opt = <K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> =>
  value === undefined ? {} : ({ [key]: value } as Record<K, V>);

/** The knob values of `params` the manifest has a knob for and takes (a stale entry is ignored); `undefined` when none is left. */
const knobsOf = (manifest: Manifest, params: ModelParams): KnobValues | undefined =>
  knobsTaken(manifest.knobs, params.params);

/** Whether `params` changes anything on `manifest`: a value is set, or a profile the manifest declares is named. */
function changesAnything(manifest: Manifest, params: ModelParams): boolean {
  const { cfg, sampler, scheduler } = params;
  return (
    [cfg, sampler, scheduler].some((value) => value !== undefined) ||
    knobsOf(manifest, params) !== undefined ||
    Object.keys(params.profiles ?? {}).some((name) => name in manifest.profiles)
  );
}

/**
 * The manifest with the user's `params` laid over it (pure): `defaults.cfg | sampler | scheduler`, `defaults.params` (the knobs the
 * manifest has) and each declared profile's `steps | longSide`, nothing else. With no params, or an empty set, it is the manifest itself. A profile the manifest lacks is ignored
 * (a stale entry); {@link modelParamIssues} is what refuses it on the way in.
 */
export function applyModelParams(manifest: Manifest, params: ModelParams | undefined): Manifest {
  if (params === undefined || !changesAnything(manifest, params)) {
    return manifest;
  }
  const { cfg, sampler, scheduler } = params;
  return {
    ...manifest,
    defaults: {
      ...manifest.defaults,
      ...(cfg === undefined ? {} : { cfg }),
      ...(sampler === undefined ? {} : { sampler }),
      ...(scheduler === undefined ? {} : { scheduler }),
      ...opt('params', knobsOf(manifest, params)),
    },
    profiles: profilesWith(manifest, params),
  };
}

/**
 * The values the manifest recommends, every one set (pure): the card's notches. A profile's steps are its own, else the model's
 * `defaults.steps`; `sampler` and `scheduler` are absent when the manifest names none.
 */
export function recommendedParams(
  manifest: Pick<Manifest, 'defaults' | 'knobs' | 'profiles'>,
): ModelParams {
  const { defaults } = manifest;
  const knobs = Object.entries(manifest.knobs ?? {}).map(([name, knob]) => [
    name,
    defaults.params?.[name] ?? knob.default,
  ]);
  return {
    cfg: defaults.cfg,
    ...(knobs.length === 0 ? {} : { params: Object.fromEntries(knobs) as KnobValues }),
    ...(defaults.sampler === undefined ? {} : { sampler: defaults.sampler }),
    ...(defaults.scheduler === undefined ? {} : { scheduler: defaults.scheduler }),
    profiles: Object.fromEntries(
      Object.entries(manifest.profiles).map(([name, profile]) => [
        name,
        { steps: profile.steps ?? defaults.steps, longSide: profile.longSide },
      ]),
    ),
  };
}
