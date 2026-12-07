import {
  builtInProfileValues,
  knobsTakenBy,
  mergeProfileValues,
  ProfileRenameInputSchema,
  ProfileValuesSchema,
  profileCopyName,
  SavedProfileSchema,
} from '@onart/contracts';

import { invalidInput, isFailure, notFound, parseInput } from './failure.ts';
import { defaultModelOf, studioModels } from './models-command.ts';
import { findByName } from './run-profile.ts';
import { ask, askChange, succeed } from './studio-call.ts';

import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type {
  KnobValues,
  ModelInfo,
  ProfileValues,
  ProfileValuesPatch,
  SavedProfile,
} from '@onart/contracts';

/** One profile as `onart profile list` shows it: what the user's profile menu holds. */
interface ProfileRow {
  /** The built-in profile's name, or the saved profile's id. */
  key: string;
  name: string;
  /** One of the user's own profiles (it can be copied, set and renamed here); a built-in one is the model's. */
  own: boolean;
  values: ProfileValues;
}

/** The values `onart profile set` changes; a field left out stays. */
export interface ProfileSetOptions {
  size?: number | undefined;
  steps?: number | undefined;
  cfg?: number | undefined;
  cfgNegative?: number | undefined;
  sampler?: string | undefined;
  scheduler?: string | undefined;
  /** The model's own knobs to set, merged by name into the ones the profile holds. */
  params?: KnobValues | undefined;
}

/** The model a profile command works on: `--model`, else the studio's default model. */
async function modelOf(
  ctx: StudioContext,
  id: string | undefined,
): Promise<ModelInfo | CliFailure> {
  const models = await studioModels(ctx);
  if (id === undefined) {
    return (
      defaultModelOf(models) ??
      notFound(
        'The studio marks no default model (none may be installed: `onart models --catalog` lists what can be downloaded); name one with --model',
        {},
      )
    );
  }
  return (
    models.find((model) => model.id === id) ??
    notFound(`No model "${id}"; known: ${models.map((model) => model.id).join(', ')}`, {
      model: id,
    })
  );
}

/** The user's saved profiles of `model`, oldest first. */
const savedOf = (ctx: StudioContext, model: ModelInfo): Promise<SavedProfile[]> =>
  ask(ctx, 'profiles.list', SavedProfileSchema.array(), (client, options) =>
    client.profiles.list({ model: model.id }, options),
  );

/** The rows of the profile menu: the model's built-in profiles, then the user's own, oldest first. */
function rowsOf(model: ModelInfo, saved: readonly SavedProfile[]): ProfileRow[] {
  return [
    ...model.profiles.map((profile) => ({
      key: profile.name,
      name: profile.label,
      own: false,
      values: builtInProfileValues(profile),
    })),
    ...saved.map((profile) => ({
      key: profile.id,
      name: profile.name,
      own: true,
      values: profile.values,
    })),
  ];
}

/** The row called `name` (its name or, for a built-in one, its key; letter case and outer spaces are forgiving). */
function rowNamed(rows: readonly ProfileRow[], name: string): ProfileRow | undefined {
  const wanted = name.trim().toLowerCase();
  return findByName(rows, name) ?? rows.find((row) => !row.own && row.key.toLowerCase() === wanted);
}

/**
 * The saved profile called `name`, or the failure that says why not: `NOT_FOUND` for a name nobody has (naming the ones there are),
 * and a refusal for a built-in profile, whose numbers are the model page's (`onart models`, settings `models.params`).
 */
function ownNamed(
  model: ModelInfo,
  saved: readonly SavedProfile[],
  name: string,
  act: string,
): SavedProfile | CliFailure {
  const own = findByName(saved, name);
  if (own !== undefined) {
    return own;
  }
  const built = rowNamed(rowsOf(model, []), name);
  return built === undefined
    ? notFound(
        `No profile "${name}" of ${model.id}; the user's own: ${saved.map((one) => one.name).join(', ') || 'none'}`,
        { profile: name, model: model.id },
      )
    : invalidInput(
        `"${built.name}" is a built-in profile of ${model.id}: its numbers are the model's (\`onart models\`, settings models.params), so ${act} works on a copy: \`onart profile copy ${built.key}\``,
        { profile: name, model: model.id },
      );
}

/** The model and the user's own profile `name` of it (`set` and `rename` work on these), or the failure that says why not. */
export async function ownProfileOf(
  ctx: StudioContext,
  name: string,
  modelId: string | undefined,
  act: string,
): Promise<{ model: ModelInfo; own: SavedProfile } | CliFailure> {
  const model = await modelOf(ctx, modelId);
  if (isFailure(model)) {
    return model;
  }
  const own = ownNamed(model, await savedOf(ctx, model), name, act);
  return isFailure(own) ? own : { model, own };
}

/**
 * `onart profile list [--model]`: the profiles of the model as the user's profile menu shows them, built-in then own, each `{ key, name, own,
 * values }`; `{ model, profiles }`.
 */
export async function profileListCommand(
  ctx: StudioContext,
  options: { model?: string | undefined },
): Promise<CliOutcome> {
  const model = await modelOf(ctx, options.model);
  if (isFailure(model)) {
    return model;
  }
  const profiles = rowsOf(model, await savedOf(ctx, model));
  return succeed(
    { model: model.id, profiles },
    `${String(profiles.length)} profile(s) of ${model.id}`,
  );
}

/**
 * `onart profile copy <name> [--model]`: saves the profile's values (a built-in one's numbers and Size, an own one's stored values)
 * as a new own profile named «<name> copy» (then «copy 2» …). The copy is applied nowhere; the answer is the new profile.
 */
export async function profileCopyCommand(
  ctx: StudioContext,
  name: string,
  options: { model?: string | undefined },
): Promise<CliOutcome> {
  const model = await modelOf(ctx, options.model);
  if (isFailure(model)) {
    return model;
  }
  const saved = await savedOf(ctx, model);
  const source = rowNamed(rowsOf(model, saved), name);
  if (source === undefined) {
    return notFound(`No profile "${name}" of ${model.id}; \`onart profile list\` lists them`, {
      profile: name,
      model: model.id,
    });
  }
  const created = await askChange(ctx, 'profiles.save', SavedProfileSchema, (client, request) =>
    client.profiles.save(
      {
        model: model.id,
        name: profileCopyName(
          source.name,
          saved.map((one) => one.name),
          'copy',
        ),
        values: source.values,
      },
      request,
    ),
  );
  return succeed(created, `profile "${created.name}" of ${model.id}`);
}

/** The patch the options stand for, each only when given. */
const patchOf = (options: ProfileSetOptions): ProfileValuesPatch => ({
  longSide: options.size,
  steps: options.steps,
  cfg: options.cfg,
  cfgWithNegative: options.cfgNegative,
  sampler: options.sampler,
  scheduler: options.scheduler,
  params: options.params,
});

/** The failure when a sampler or scheduler in `patch` is not one the model lists (the panel would ignore it). */
function unlisted(model: ModelInfo, patch: ProfileValuesPatch): CliFailure | undefined {
  const checks = [
    ['sampler', patch.sampler, model.samplers],
    ['scheduler', patch.scheduler, model.schedulers],
  ] as const;
  for (const [kind, value, offered] of checks) {
    if (value !== undefined && !offered.includes(value)) {
      return invalidInput(
        `${model.id} has no ${kind} "${value}"; it lists: ${offered.join(', ')}`,
        {
          [kind]: value,
        },
      );
    }
  }
  return undefined;
}

/** The failure when a knob in `params` is not one the model has or a value its knob takes (the panel would ignore it). */
function unknownKnob(model: ModelInfo, params: KnobValues | undefined): CliFailure | undefined {
  const taken = knobsTakenBy(model, params);
  const missing = Object.keys(params ?? {}).find((name) => !(name in (taken ?? {})));
  if (missing === undefined) {
    return undefined;
  }
  const lists = (model.knobs ?? []).map((knob) => knob.name).join(', ');
  return invalidInput(
    `${model.id} has no knob "${missing}" that takes ${String(params?.[missing])}; its knobs: ${lists === '' ? 'none' : lists}`,
    { param: missing },
  );
}

/** The patch with the knobs merged by name over the profile's own (the other values replace, as `mergeProfileValues` does). */
const withKnobValues = (own: ProfileValues, patch: ProfileValuesPatch): ProfileValuesPatch =>
  patch.params === undefined ? patch : { ...patch, params: { ...own.params, ...patch.params } };

/**
 * `onart profile set <name> [--model] [--size N] [--steps N] [--cfg X] [--cfg-negative X] [--sampler S] [--scheduler S] [--param name=value]`:
 * the user's own profile takes the values given on top of the ones it holds (`mergeProfileValues`, the merge of the panel's page).
 * A built-in profile is refused. The answer is the updated profile.
 */
export async function profileSetCommand(
  ctx: StudioContext,
  name: string,
  options: ProfileSetOptions & { model?: string | undefined },
): Promise<CliOutcome> {
  const patch = patchOf(options);
  if (Object.values(patch).every((value) => value === undefined)) {
    return invalidInput(
      'Give at least one of --size, --steps, --cfg, --cfg-negative, --sampler, --scheduler, --param',
    );
  }
  const found = await ownProfileOf(ctx, name, options.model, 'set');
  if (isFailure(found)) {
    return found;
  }
  const { model, own } = found;
  const refused = unlisted(model, patch) ?? unknownKnob(model, patch.params);
  if (refused !== undefined) {
    return refused;
  }
  const values = parseInput(
    ProfileValuesSchema,
    mergeProfileValues(own.values, withKnobValues(own.values, patch)),
    'Invalid profile values',
  );
  if (isFailure(values)) {
    return values;
  }
  const updated = await askChange(ctx, 'profiles.update', SavedProfileSchema, (client, request) =>
    client.profiles.update({ id: own.id, values }, request),
  );
  return succeed(updated, `profile "${updated.name}" of ${model.id}`);
}

/** `onart profile rename <name> <new> [--model]`: the user's own profile under a new name (a name the model already has is `CONFLICT`). */
export async function profileRenameCommand(
  ctx: StudioContext,
  name: string,
  to: string,
  options: { model?: string | undefined },
): Promise<CliOutcome> {
  const found = await ownProfileOf(ctx, name, options.model, 'rename');
  if (isFailure(found)) {
    return found;
  }
  const { model, own } = found;
  // a name longer than the studio keeps is refused before any call, as the API would
  const input = parseInput(
    ProfileRenameInputSchema,
    { id: own.id, name: to },
    'Invalid profile name',
  );
  if (isFailure(input)) {
    return input;
  }
  const renamed = await askChange(ctx, 'profiles.rename', SavedProfileSchema, (client, request) =>
    client.profiles.rename(input, request),
  );
  return succeed(renamed, `profile "${renamed.name}" of ${model.id}`);
}
