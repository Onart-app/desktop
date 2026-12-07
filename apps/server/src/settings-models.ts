import { AppError, isRecord, modelParamIssues, recommendedParams } from '@onart/contracts';

import type {
  Manifest,
  ModelParams,
  ModelParamsPatch,
  ModelsSettingsPatchSchema,
} from '@onart/contracts';
import type { z } from 'zod';

/** A validated change of the models section: model id → role → variant id, merged per model and role. */
export type ModelsPatch = z.output<typeof ModelsSettingsPatchSchema>;

/** Looks a model's manifest up in the registry; `undefined` for an unknown model. */
export type ManifestOf = (model: string) => Manifest | undefined;

const refused = (message: string, model: string, role: string, variant: string): AppError =>
  new AppError('INVALID_INPUT', message, {
    details: { key: 'models.variants', model, role, variant },
  });

/** Why the registry cannot honour `variant` for `role` of `model`, or `undefined` when it can. */
const roleRefusal = (
  manifest: Manifest | undefined,
  model: string,
  role: string,
  variant: string,
): AppError | undefined => {
  if (manifest === undefined) {
    return refused(`The model "${model}" is unknown.`, model, role, variant);
  }
  const entry = manifest.sources?.[role];
  if (entry === undefined) {
    return refused(`The model "${model}" has no files for "${role}".`, model, role, variant);
  }
  return entry.variants.some((one) => one.id === variant)
    ? undefined
    : refused(
        `The role "${role}" of "${model}" has no variant "${variant}".`,
        model,
        role,
        variant,
      );
};

/**
 * The first choice of a change that the registry cannot honour: an unknown model, a role the model has no files for,
 * or a variant its role does not list (`INVALID_INPUT`, `details { key: 'models.variants', model, role, variant }`).
 * Undefined when every choice is fine. A role set to `null` (clearing a choice) is never judged, nor is a stale id that is
 * already stored (only what is named).
 */
export const variantRefusal = (
  patch: ModelsPatch | undefined,
  manifestOf: ManifestOf,
): AppError | undefined => {
  for (const [model, roles] of Object.entries(patch?.variants ?? {})) {
    const manifest = manifestOf(model);
    for (const [role, variant] of Object.entries(roles)) {
      const refusal = variant === null ? undefined : roleRefusal(manifest, model, role, variant);
      if (refusal !== undefined) {
        return refusal;
      }
    }
  }
  return undefined;
};

/** The roles of one stored model, as far as the file holds plain strings. */
const rolesOf = (stored: unknown): Record<string, string> =>
  isRecord(stored)
    ? Object.fromEntries(
        Object.entries(stored).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      )
    : {};

/** The values of a params patch that set something: the nulls (removals) left out, so only what is stored gets judged. */
const setValues = (patch: ModelParamsPatch): ModelParams => {
  const profiles = Object.entries(patch.profiles ?? {}).flatMap(([name, values]) => {
    if (values === null) {
      return [];
    }
    const kept = {
      ...(values.steps == null ? {} : { steps: values.steps }),
      ...(values.longSide == null ? {} : { longSide: values.longSide }),
    };
    return [[name, kept] as const];
  });
  const knobs = Object.entries(patch.params ?? {}).flatMap(([name, value]) =>
    value == null ? [] : [[name, value] as const],
  );
  return {
    ...(patch.cfg == null ? {} : { cfg: patch.cfg }),
    ...(patch.sampler == null ? {} : { sampler: patch.sampler }),
    ...(patch.scheduler == null ? {} : { scheduler: patch.scheduler }),
    ...(knobs.length === 0 ? {} : { params: Object.fromEntries(knobs) }),
    ...(profiles.length === 0 ? {} : { profiles: Object.fromEntries(profiles) }),
  };
};

/**
 * The first value of a `models.params` change that its model cannot honour: an unknown model, or a value outside the manifest's
 * ranges and lists (`INVALID_INPUT`, `details { key: 'models.params', model, field, reason? }`, see `ModelParamsRefusal`).
 * Undefined when every value is fine; removals (`null`) are never judged.
 */
export const paramsRefusal = (
  patch: ModelsPatch | undefined,
  manifestOf: ManifestOf,
): AppError | undefined => {
  for (const [model, params] of Object.entries(patch?.params ?? {})) {
    if (params === null) {
      continue;
    }
    const manifest = manifestOf(model);
    if (manifest === undefined) {
      return new AppError('INVALID_INPUT', `The model "${model}" is unknown.`, {
        details: { key: 'models.params', model, field: 'model' },
      });
    }
    const issue = modelParamIssues(manifest, setValues(params))[0];
    if (issue !== undefined) {
      return new AppError('INVALID_INPUT', `${model}: ${issue.message}.`, {
        details: { key: 'models.params', model, field: issue.field, reason: issue.reason },
      });
    }
  }
  return undefined;
};

/** `value` unless it is the recommendation (a departure that equals the recommended value is no departure). */
const departure = <T>(value: T | undefined, recommended: T | undefined): { value?: T } =>
  value === undefined || value === recommended ? {} : { value };

/** One profile's change: its values, each `null` to remove, or `null` for the whole profile. */
type ProfilePatch = NonNullable<ModelParamsPatch['profiles']>[string];

/** One profile's stored values with the patch laid on top; a value that is `null` or the recommended one goes. */
const profileFile = (
  stored: unknown,
  patch: ProfilePatch,
  recommended: { steps?: number | undefined; longSide?: number | undefined } | undefined,
): Record<string, number> => {
  if (patch === null) {
    return {};
  }
  const kept = isRecord(stored) ? stored : {};
  const out: Record<string, number> = {};
  for (const key of ['steps', 'longSide'] as const) {
    const next = patch[key] === undefined ? kept[key] : patch[key];
    const { value } = departure(typeof next === 'number' ? next : undefined, recommended?.[key]);
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
};

/** The knob values after a change: the patch over what is stored, a `null` or a value equal to the knob's own default removed. */
const knobFile = (
  stored: unknown,
  patch: ModelParamsPatch['params'],
  recommended: ModelParams['params'],
): NonNullable<ModelParams['params']> => {
  const kept = isRecord(stored) ? stored : {};
  const merged = { ...kept, ...patch };
  return Object.fromEntries(
    Object.entries(merged).filter(
      (entry): entry is [string, string | number | boolean] =>
        entry[1] !== null && entry[1] !== undefined && entry[1] !== recommended?.[entry[0]],
    ),
  );
};

/**
 * One model's stored parameters after a change: the patch laid over what is stored, every value that is `null` or equal to the
 * manifest's recommendation removed, an emptied profile removed. `{}` when nothing departs any more.
 */
const paramsOf = (
  stored: unknown,
  patch: ModelParamsPatch,
  manifest: Manifest | undefined,
): ModelParams => {
  const kept = isRecord(stored) ? stored : {};
  const recommended = manifest === undefined ? undefined : recommendedParams(manifest);
  const text = (key: 'sampler' | 'scheduler'): string | undefined => {
    const next = patch[key] === undefined ? kept[key] : patch[key];
    return departure(typeof next === 'string' ? next : undefined, recommended?.[key]).value;
  };
  const number = (key: 'cfg'): number | undefined => {
    const next = patch[key] === undefined ? kept[key] : patch[key];
    return departure(typeof next === 'number' ? next : undefined, recommended?.[key]).value;
  };
  const keptProfiles = isRecord(kept.profiles) ? kept.profiles : {};
  const names = new Set([...Object.keys(keptProfiles), ...Object.keys(patch.profiles ?? {})]);
  const profiles = Object.fromEntries(
    [...names]
      .map((name) => {
        const given = patch.profiles?.[name];
        return [
          name,
          profileFile(
            keptProfiles[name],
            given === undefined ? {} : given,
            recommended?.profiles?.[name],
          ),
        ] as const;
      })
      .filter(([, values]) => Object.keys(values).length > 0),
  );
  const cfg = number('cfg');
  const sampler = text('sampler');
  const scheduler = text('scheduler');
  const params = knobFile(kept.params, patch.params, recommended?.params);
  return {
    ...(cfg === undefined ? {} : { cfg }),
    ...(sampler === undefined ? {} : { sampler }),
    ...(scheduler === undefined ? {} : { scheduler }),
    ...(Object.keys(params).length === 0 ? {} : { params }),
    ...(Object.keys(profiles).length === 0 ? {} : { profiles }),
  };
};

/** The `params` table after a change: merged per model and field, a model left empty leaves the table. */
const paramsFile = (
  stored: unknown,
  patch: NonNullable<ModelsPatch['params']>,
  manifestOf: ManifestOf,
): Record<string, unknown> => {
  const table = isRecord(stored) ? stored : {};
  const changed = Object.entries(patch).map(([model, change]) => {
    const next = change === null ? {} : paramsOf(table[model], change, manifestOf(model));
    return [model, next] as const;
  });
  const untouched = Object.entries(table).filter(
    ([model]) => !changed.some(([id]) => id === model),
  );
  return Object.fromEntries([
    ...untouched,
    ...changed.filter(([, next]) => Object.keys(next).length > 0),
  ]);
};

/** The `families` table after a change: the patch laid over what is stored, a model set to `null` leaves it. */
const familiesFile = (
  stored: unknown,
  patch: NonNullable<ModelsPatch['families']>,
): Record<string, string> => {
  const kept = isRecord(stored) ? stored : {};
  return Object.fromEntries(
    Object.entries({ ...kept, ...patch }).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
};

/**
 * The `models` section of `config.json` after a change: the roles the patch names are merged into the stored
 * ones per model, a role set to `null` is removed (the way back to the default or the fit pick), a role set to its manifest default is removed (not for a catalog model, whose default is a choice), and a model left with no role is removed, so the
 * file holds only departures from the defaults. `params` follows the same rule per model and field
 * ({@link paramsFile}). Other keys of the section and the models the patch does not name stay as they were. `patch` has
 * passed {@link variantRefusal} and {@link paramsRefusal}.
 */
export const modelsFile = (
  stored: unknown,
  patch: ModelsPatch,
  manifestOf: ManifestOf,
): Record<string, unknown> => {
  const root = isRecord(stored) ? stored : {};
  const params =
    patch.params === undefined ? {} : { params: paramsFile(root.params, patch.params, manifestOf) };
  const families =
    patch.families === undefined ? {} : { families: familiesFile(root.families, patch.families) };
  if (patch.variants === undefined) {
    return { ...root, ...params, ...families };
  }
  const kept = isRecord(root.variants) ? root.variants : {};
  const changed = Object.entries(patch.variants ?? {}).map(([model, roles]) => {
    const manifest = manifestOf(model);
    // A model with files loads the variant that fits this GPU when nothing is chosen, so the manifest
    // default is a choice like any other and is kept: dropping it would hand the role back to the fit pick.
    const fitPicked = manifest?.sources !== undefined;
    const merged = Object.entries({ ...rolesOf(kept[model]), ...roles }).filter(
      (entry): entry is [string, string] =>
        // `null` clears the choice; a model with no files has no default to depart from
        entry[1] !== null && (fitPicked || manifest?.sources?.[entry[0]]?.default !== entry[1]),
    );
    return [model, merged] as const;
  });
  const untouched = Object.entries(kept).filter(([model]) => !changed.some(([id]) => id === model));
  const variants: Record<string, unknown> = Object.fromEntries([
    ...untouched,
    ...changed
      .filter(([, merged]) => merged.length > 0)
      .map(([model, merged]): [string, unknown] => [model, Object.fromEntries(merged)]),
  ]);
  return { ...root, variants, ...params, ...families };
};
