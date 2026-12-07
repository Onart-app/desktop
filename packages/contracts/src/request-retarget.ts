import { EDIT_MODE } from './manifest.ts';
import { editsFromBase, modeTakesLoras, promptOptional, textModeOf } from './model-info.ts';
import { editsAnArea, PROMPT_MISSING_HINT } from './request-check.ts';
import { fitSizeInto, largestAreaSide } from './size-at-area.ts';

import type { Frame } from './frame.ts';
import type { ModelInfo, ModelLimits, ModelModeInfo, ModelProfileInfo } from './model-info.ts';
import type { RequestIssue } from './request-check.ts';
import type { GenerationRequest, StoredGenerationRequest } from './request.ts';

/** What a request loses on its way to another model; the names of the request's own fields. */
export const RETARGET_DROPS = [
  'profile',
  'steps',
  'cfg',
  'sampler',
  'scheduler',
  'params',
  'loras',
  'negative',
  'transparent',
  'strength',
  'size',
] as const;

/** One field of a request that the other model did not take (or, for `size`, took fitted to its limits). */
export type RetargetDrop = (typeof RETARGET_DROPS)[number];

/** A request fitted to another model, or why the model cannot take it. */
export type Retargeted =
  | { readonly ok: true; readonly request: GenerationRequest; readonly dropped: RetargetDrop[] }
  | { readonly ok: false; readonly issues: RequestIssue[] };

/** What fitting one part of a request to the target gives: the fields it sets and what it left out. */
interface Fitted {
  readonly set: Partial<GenerationRequest>;
  readonly dropped: RetargetDrop[];
}

/** The fields the fitting parts rebuild for the target; every other field of the stored request goes over as it is. */
const FITTED_FIELDS = new Set([
  'advanced',
  'loras',
  'profile',
  'negative',
  'transparent',
  'strength',
  'aspect',
  'size',
]);

/** The fields of the original ask that are not the new one's: who made it, and a bypass of the cache. */
const ASKER_FIELDS = new Set(['author', 'force']);

/** `source` without the named keys. */
const without = <T extends object>(source: T, keys: ReadonlySet<string>): T =>
  Object.fromEntries(Object.entries(source).filter(([key]) => !keys.has(key))) as T;

/** The pictures of a request: the part a mode's inputs are matched against. */
type Pictures = Pick<StoredGenerationRequest, 'refs' | 'init' | 'mask' | 'images'>;

const issue = (
  code: RequestIssue['code'],
  path: RequestIssue['path'],
  message: string,
): RequestIssue => ({ code, path, message });

/** Whether the mode takes exactly these pictures (the match `validateRequest` makes, by the mode's inputs). */
const takesPictures = ({ inputs }: ModelModeInfo, given: Pictures): boolean => {
  const refs = given.refs?.length ?? 0;
  const named = inputs.images ?? [];
  const refsFit =
    inputs.refs === null ? refs === 0 : refs >= inputs.refs.min && refs <= inputs.refs.max;
  return (
    refsFit &&
    inputs.init === (given.init !== undefined) &&
    inputs.mask === (given.mask !== undefined) &&
    Object.keys(given.images ?? {}).every((name) => named.some((input) => input.name === name)) &&
    named.every((input) => {
      const count = given.images?.[input.name]?.length ?? 0;
      return count >= input.min && count <= input.max;
    })
  );
};

const hasPictures = (given: Pictures): boolean =>
  (given.refs?.length ?? 0) > 0 ||
  given.init !== undefined ||
  given.mask !== undefined ||
  Object.values(given.images ?? {}).some((list) => list.length > 0);

/** Why no mode of the model takes the pictures: each kind of picture it has no place for, else the combination. */
function pictureIssues(target: ModelInfo, given: Pictures): RequestIssue[] {
  const refs = given.refs?.length ?? 0;
  const asks: { asked: boolean; some: (mode: ModelModeInfo) => boolean; issue: RequestIssue }[] = [
    {
      asked: refs > 0,
      some: ({ inputs }) => inputs.refs !== null && inputs.refs.max >= refs,
      issue: issue('refs-count', ['refs'], `${target.name} takes no ${String(refs)} refs`),
    },
    {
      asked: given.init !== undefined,
      some: ({ inputs }) => inputs.init,
      issue: issue('init-not-taken', ['init'], `${target.name} takes no init image`),
    },
    {
      asked: given.mask !== undefined,
      some: ({ inputs }) => inputs.mask,
      issue: issue('mask-not-taken', ['mask'], `${target.name} takes no mask`),
    },
    ...Object.keys(given.images ?? {}).map((name) => ({
      asked: true,
      some: ({ inputs }: ModelModeInfo) =>
        inputs.images?.some((input) => input.name === name) === true,
      issue: issue(
        'image-not-taken',
        ['images', name],
        `${target.name} takes no image input ${name}`,
      ),
    })),
  ];
  const issues = asks
    .filter(({ asked, some }) => asked && !target.modes.some(some))
    .map((ask) => ask.issue);
  return issues.length > 0
    ? issues
    : [issue('unknown-mode', ['mode'], `${target.name} has no mode that takes these pictures`)];
}

/**
 * The mode of the target for the request: the text mode when there are no pictures; else the mode that takes exactly them,
 * the stored mode's own name first, then one that edits from a base when the stored one did. Undefined: none does.
 */
function modeFor(stored: StoredGenerationRequest, target: ModelInfo): ModelModeInfo | undefined {
  const blank = stored.prompt.trim() === '';
  const usable = target.modes.filter(
    (mode) =>
      takesPictures(mode, stored) &&
      !(blank && !promptOptional(mode) && !editsAnArea(mode.inputs.mask, stored)),
  );
  const text = textModeOf(target.modes);
  if (!hasPictures(stored) && text !== undefined && usable.includes(text)) {
    return text;
  }
  const wantsBase = stored.mode === EDIT_MODE;
  return (
    usable.find((mode) => mode.name === stored.mode) ??
    usable.find((mode) => editsFromBase(mode) === wantsBase) ??
    usable.at(0)
  );
}

/** The issues of a request no mode of the target takes: a blank prompt where the mode needs one, else the pictures. */
function modeIssues(stored: StoredGenerationRequest, target: ModelInfo): RequestIssue[] {
  const onlyPromptMissing =
    stored.prompt.trim() === '' && target.modes.some((mode) => takesPictures(mode, stored));
  return onlyPromptMissing
    ? [
        issue(
          'prompt-missing',
          ['prompt'],
          `${target.name} needs a prompt (${PROMPT_MISSING_HINT})`,
        ),
      ]
    : pictureIssues(target, stored);
}

/** `value` inside `[min, max]`. */
const within = (value: number, range: { min: number; max: number }): boolean =>
  value >= range.min && value <= range.max;

/** An area side (`size`) held between the smallest side and the largest area side the model takes. */
const clamp = (value: number, limits: ModelLimits): number =>
  Math.min(largestAreaSide(limits), Math.max(limits.minSide, value));

/** The request's `aspect` and `size` fitted to the model's limits; `size` is named when either changed. */
function fitSize(
  { aspect, size }: Pick<StoredGenerationRequest, 'aspect' | 'size'>,
  limits: ModelLimits | undefined,
): Fitted {
  const box =
    limits !== undefined && typeof aspect === 'object' ? fitSizeInto(aspect, limits) : aspect;
  const side = limits !== undefined && size !== undefined ? clamp(size, limits) : size;
  const moved = side !== size || JSON.stringify(box) !== JSON.stringify(aspect);
  return {
    set: {
      ...(box === undefined ? {} : { aspect: box }),
      ...(side === undefined ? {} : { size: side }),
    },
    dropped: moved ? ['size'] : [],
  };
}

/** The profile when the target has it; else none (the target's default stands in) and `profile` named. */
function fitProfile(profile: string | undefined, target: ModelInfo): Fitted {
  if (profile === undefined) {
    return { set: {}, dropped: [] };
  }
  return target.profiles.some((one) => one.name === profile)
    ? { set: { profile }, dropped: [] }
    : { set: {}, dropped: ['profile'] };
}

/** The profile the request runs under on the target: the one it names, else the target's default. */
const baseProfile = (
  target: ModelInfo,
  profile: string | undefined,
): ModelProfileInfo | undefined =>
  target.profiles.find((one) => one.name === profile) ??
  target.profiles.find((one) => one.default === true) ??
  target.profiles.at(0);

/** Whether the object holds any key. */
const hasKeys = (value: object | undefined): boolean => Object.keys(value ?? {}).length > 0;

const NOTHING: Fitted = { set: {}, dropped: [] };

/** The parts of a fitting put together: every field they set, every drop they name. */
const merged = (parts: readonly Fitted[]): Fitted => ({
  set: Object.assign({}, ...parts.map((part) => part.set)) as Partial<GenerationRequest>,
  dropped: parts.flatMap((part) => part.dropped),
});

/** A field of the request: set when the target `takes` it, else named; nothing when the request has none. */
const takes = (name: RetargetDrop, value: unknown, taken: boolean): Fitted => {
  if (value === undefined) {
    return NOTHING;
  }
  return taken ? { set: { [name]: value }, dropped: [] } : { set: {}, dropped: [name] };
};

/** One value of the sampling block: kept when offered and not already the profile's own, named when not offered. */
const sampling = (
  name: 'steps' | 'cfg' | 'sampler' | 'scheduler',
  value: number | string | undefined,
  offered: boolean,
  differs: boolean,
): { kept?: [string, number | string][]; dropped?: RetargetDrop } => {
  if (value === undefined) {
    return {};
  }
  if (!offered) {
    return { dropped: name };
  }
  return differs ? { kept: [[name, value]] } : {};
};

/**
 * The sampling block: steps and cfg inside the target's ranges (and not just the profile's own value), a sampler or scheduler it
 * lists. The model's own knobs are never carried: the panel clears them on a model switch too.
 */
function fitAdvanced(
  advanced: StoredGenerationRequest['advanced'],
  target: ModelInfo,
  base: ModelProfileInfo | undefined,
): Fitted {
  const { steps, cfg, sampler, scheduler, params } = advanced ?? {};
  const picks = [
    sampling('steps', steps, within(steps ?? 0, target.steps), steps !== base?.steps),
    sampling(
      'cfg',
      cfg,
      within(cfg ?? 0, target.cfg),
      cfg !== base?.cfg || cfg !== base?.cfgWithNegative,
    ),
    sampling('sampler', sampler, target.samplers.includes(sampler ?? ''), true),
    sampling('scheduler', scheduler, target.schedulers.includes(scheduler ?? ''), true),
  ];
  const kept = Object.fromEntries(picks.flatMap((pick) => pick.kept ?? []));
  return {
    set: hasKeys(kept) ? { advanced: kept } : {},
    dropped: [
      ...picks.flatMap((pick) => pick.dropped ?? []),
      ...(hasKeys(params) ? ['params' as const] : []),
    ],
  };
}

/** What the target and the chosen mode take of the rest: LoRAs, a negative, transparency, a strength. */
function fitSupport(
  stored: StoredGenerationRequest,
  target: ModelInfo,
  mode: ModelModeInfo,
): Fitted {
  const loras = stored.loras?.length === 0 ? undefined : stored.loras;
  const { negative } = stored;
  return merged([
    takes('loras', loras, modeTakesLoras(target, mode)),
    takes('negative', negative, target.supports.negative || negative?.trim() === ''),
    takes(
      'transparent',
      stored.transparent === true ? true : undefined,
      target.supports.transparent,
    ),
    takes('strength', stored.strength, mode.inputs.strength !== undefined),
  ]);
}

/**
 * Fits a stored request to another model (the one owner of what carries across models, for the SPA, `onart` and MCP): the
 * prompt, style, negative text, pictures and size stay; the mode becomes the target's mode for those pictures. A profile the
 * target lacks, steps, cfg, a sampler or scheduler outside what it offers, the model's own knobs, LoRAs it takes none of,
 * a negative or transparency it lacks and a strength its mode takes none of are left out and named in `dropped`; a size outside its limits is fitted and named
 * `size`. When no mode of the target takes the pictures there is no request, only the `issues`. The result is meant to pass
 * `validateRequest` for the model; a LoRA count or strength range, which a model's description does not carry, is the one
 * thing the server may still refuse.
 */
export function retargetRequest(stored: StoredGenerationRequest, target: ModelInfo): Retargeted {
  const mode = modeFor(stored, target);
  if (mode === undefined) {
    return { ok: false, issues: modeIssues(stored, target) };
  }
  const profile = fitProfile(stored.profile, target);
  const base = baseProfile(target, profile.set.profile);
  const fitted = merged([
    profile,
    fitAdvanced(stored.advanced, target, base),
    fitSupport(stored, target, mode),
    fitSize(stored, target.limits),
  ]);
  const request: GenerationRequest = {
    ...without(stored, FITTED_FIELDS),
    model: target.id,
    mode: mode.name,
    ...fitted.set,
  };
  return { ok: true, request, dropped: fitted.dropped };
}

/**
 * The request «the same frame on another model» sends: the frame's stored request fitted to `target`, in the frame's project
 * and thread, with the frame's seed (so the pair differs by the model alone and a repeat answers from the gallery), `of` the
 * frame, and no author or `force` of the original: the caller adds its own author.
 */
export function otherModelRequest(
  frame: Pick<Frame, 'id' | 'projectId' | 'threadId'> & { seed: number },
  stored: StoredGenerationRequest,
  target: ModelInfo,
): Retargeted {
  const fitted = retargetRequest(stored, target);
  if (!fitted.ok) {
    return fitted;
  }
  return {
    ...fitted,
    request: {
      ...without(fitted.request, ASKER_FIELDS),
      projectId: frame.projectId,
      threadId: frame.threadId,
      seeds: [frame.seed],
      of: frame.id,
    },
  };
}
