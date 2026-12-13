import { DETAIL_STRENGTH } from './area-mask.ts';
import { editsFromBase, initModeOf, maskModeOf } from './model-info.ts';

import type { Frame, GeneratedFrame } from './frame.ts';
import type { ModelInfo, ModelModeInfo } from './model-info.ts';
import type { GenerationRequest, ImageRef, StoredGenerationRequest } from './request.ts';
import type { Turn } from './turn.ts';

/** The profile «Деталізувати» renders at when the model's manifest names none: img2img from the frame, at the detail size. */
const REFINE_PROFILE = 'detail';

/**
 * The img2img strength `frames.crop` redraws a picture scaled past its own pixels at (`redraw`): low, so the model sharpens the
 * enlarged picture and keeps what it shows.
 */
export const CROP_REDRAW_STRENGTH = 0.35;

/** The profile «Деталізувати» renders `model` at: its manifest's `refine.to`, else {@link REFINE_PROFILE}. */
export const refineProfileOf = (model: ModelInfo | undefined): string =>
  model?.refine?.to ?? REFINE_PROFILE;

/**
 * The pictures a frame's own generation drew with besides its start image: the references in the request's order and each named
 * input's pictures. What a detail pass of the frame may carry.
 */
export interface FramePictures {
  readonly refs: readonly ImageRef[];
  readonly images: Readonly<Record<string, readonly ImageRef[]>>;
}

/** No pictures: a frame made without references, or a request that is gone. */
export const NO_PICTURES: FramePictures = { refs: [], images: {} };

/** How many pictures `pictures` holds, references and named ones together. */
const countOf = ({ refs, images }: FramePictures): number =>
  refs.length + Object.values(images).reduce((sum, list) => sum + list.length, 0);

/** Whether `pictures` holds any. */
export const hasFramePictures = (pictures: FramePictures): boolean => countOf(pictures) > 0;

/**
 * The request a generated frame came from among its thread's turns, or undefined when its turn is not a generation (a procedure's
 * turn) or is gone. The one rule of «the request a frame came from».
 */
export function requestOfTurn(
  turns: readonly Turn[],
  frame: Pick<GeneratedFrame, 'turnId'>,
): StoredGenerationRequest | undefined {
  const turn = turns.find((one) => one.id === frame.turnId);
  return turn?.kind === 'generate' ? turn.request : undefined;
}

/**
 * The pictures `frame` drew with, from the request its turn stored (the sidecar keeps only their hashes): the stored references in
 * order, cut to the count the frame used, and each named input's pictures cut the same way. A request that is gone has none.
 */
export function framePictures(
  frame: Pick<GeneratedFrame, 'refs' | 'images'>,
  stored: Pick<StoredGenerationRequest, 'refs' | 'images'> | undefined,
): FramePictures {
  const images = Object.entries(stored?.images ?? {}).flatMap(([name, ids]) => {
    const used = ids.slice(0, frame.images?.[name]?.length ?? 0);
    return used.length === 0 ? [] : [[name, used] as const];
  });
  return {
    refs: (stored?.refs ?? []).slice(0, frame.refs.length),
    images: Object.fromEntries(images),
  };
}

/** `pictures` without the ones `gone` names, and how many that took away: a reference in the trash or purged is left out. */
export function leaveGone(
  pictures: FramePictures,
  gone: ReadonlySet<string>,
): { pictures: FramePictures; gone: number } {
  const kept: FramePictures = {
    refs: pictures.refs.filter((ref) => !gone.has(ref)),
    images: Object.fromEntries(
      Object.entries(pictures.images)
        .map(([name, list]) => [name, list.filter((ref) => !gone.has(ref))] as const)
        .filter(([, list]) => list.length > 0),
    ),
  };
  return { pictures: kept, gone: countOf(pictures) - countOf(kept) };
}

/** What a detail pass carries of a frame's pictures: the request fields to set, and how many pictures its mode could not take. */
export interface Carried {
  readonly refs?: ImageRef[];
  readonly images?: Record<string, ImageRef[]>;
  /** The pictures the frame had that the mode takes no place for (or no room for): said to the person once. */
  readonly left: number;
}

/**
 * What a pass in `mode` of `model` carries of `pictures`: the references up to the mode's `refs.max` and each named input up to its
 * `max`, in their order; a name the mode lacks is left out. Everything else is counted in `left`.
 */
export function carriedBy(
  model: ModelInfo | undefined,
  mode: string,
  pictures: FramePictures,
): Carried {
  const inputs = model?.modes.find((one) => one.name === mode)?.inputs;
  const refs = pictures.refs.slice(0, inputs?.refs?.max ?? 0);
  const images = Object.fromEntries(
    Object.entries(pictures.images).flatMap(([name, list]) => {
      const taken = list.slice(0, inputs?.images?.find((one) => one.name === name)?.max ?? 0);
      return taken.length === 0 ? [] : [[name, taken]];
    }),
  );
  return {
    ...(refs.length === 0 ? {} : { refs }),
    ...(Object.keys(images).length === 0 ? {} : { images }),
    left: countOf(pictures) - countOf({ refs, images }),
  };
}

/** The request fields of `carried`: none when it carries nothing, so a frame made without pictures asks what it always asked. */
const carriedFields = (
  carried: Carried | undefined,
): Pick<GenerationRequest, 'refs' | 'images'> => ({
  ...(carried?.refs === undefined ? {} : { refs: carried.refs }),
  ...(carried?.images === undefined ? {} : { images: carried.images }),
});

/** Whether a mode takes a place for some of `pictures`: references, or a named input one of them is for. */
const takesSome = ({ inputs }: ModelModeInfo, pictures: FramePictures): boolean =>
  (inputs.refs !== null && pictures.refs.length > 0) ||
  (inputs.images ?? []).some((input) => (pictures.images[input.name]?.length ?? 0) > 0);

/** Whether `pictures` hold the fewest the mode needs of references and of each named input. */
const satisfiedBy = ({ inputs }: ModelModeInfo, pictures: FramePictures): boolean =>
  pictures.refs.length >= (inputs.refs?.min ?? 0) &&
  (inputs.images ?? []).every((input) => (pictures.images[input.name]?.length ?? 0) >= input.min);

/** The first of `modes` that takes pictures to carry and has all it needs of them, else `fallback`. */
const carrying = (
  modes: readonly ModelModeInfo[],
  pictures: FramePictures | undefined,
  fallback: ModelModeInfo | undefined,
): ModelModeInfo | undefined =>
  pictures === undefined
    ? fallback
    : (modes.find((mode) => takesSome(mode, pictures) && satisfiedBy(mode, pictures)) ?? fallback);

/**
 * The mode «Деталізувати» runs in for `model`: its image-to-image mode (`initModeOf`: an init image, no mask, no references
 * needed), provided the model has the profile it refines at. With `pictures` to carry the first image-to-image mode that takes
 * them and has all it needs of them comes first, so the references reach the detail pass. Null when the model cannot (the action
 * is then hidden).
 */
export function refineModeOf(
  model: ModelInfo | undefined,
  pictures?: FramePictures,
): string | null {
  const profile = refineProfileOf(model);
  if (model?.profiles.some((item) => item.name === profile) !== true) {
    return null;
  }
  const starts = model.modes.filter((mode) => mode.inputs.init && !mode.inputs.mask);
  return carrying(starts, pictures, initModeOf(model.modes))?.name ?? null;
}

/**
 * How «Деталізувати» runs a frame: its `mode`, what it `carried` of the frame's pictures, and, when the mode is a mask mode run
 * over a mask the size of the frame, `whole` with the strength it redraws at (the caller makes that mask, {@link wholeFrameMask}).
 */
export interface RefinePlan {
  readonly mode: string;
  readonly carried: Carried;
  readonly whole?: { readonly strength?: number };
}

/**
 * The plan «Деталізувати» of a frame with `pictures` runs on `model`, for the window, `onart run --refine` and MCP: the image-to-image
 * mode (`refineModeOf`) with the pictures it takes. When the frame has pictures and that mode takes none, but a mode that takes a start
 * image and a mask (not one that edits from a base) takes them, the pass runs in that mode over a mask that covers the whole frame, at
 * the image-to-image mode's strength; a frame with no pictures, or a mode that takes them, changes nothing. Null when the model cannot
 * refine (`refineModeOf`).
 */
export function refinePlanOf(
  model: ModelInfo | undefined,
  pictures: FramePictures,
): RefinePlan | null {
  const mode = refineModeOf(model, pictures);
  if (model === undefined || mode === null) {
    return null;
  }
  const carried = carriedBy(model, mode, pictures);
  if (!hasFramePictures(pictures) || carried.refs !== undefined || carried.images !== undefined) {
    return { mode, carried };
  }
  const masked = model.modes.filter(
    (one) => one.inputs.init && one.inputs.mask && !editsFromBase(one),
  );
  const whole = carrying(masked, pictures, undefined);
  if (whole === undefined) {
    return { mode, carried };
  }
  const strength = model.modes.find((one) => one.name === mode)?.inputs.strength;
  return {
    mode: whole.name,
    carried: carriedBy(model, whole.name, pictures),
    whole:
      strength === undefined
        ? {}
        : { strength: Math.min(DETAIL_STRENGTH.max, Math.max(DETAIL_STRENGTH.min, strength)) },
  };
}

/** The largest number a request's `w:h` ratio part may have (the contract allows three digits). */
const MAX_RATIO_PART = 999;

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** A width and a height in lowest terms (`1024 × 1536` is `2 × 3`). */
export function lowestTerms(width: number, height: number): { w: number; h: number } {
  const divisor = gcd(width, height);
  return { w: width / divisor, h: height / divisor };
}

/**
 * The `w:h` ratio of a frame, in lowest terms and within the contract's three digits per part
 * (`1024×1536` is `2:3`). An odd size whose reduced parts are still too big is scaled down to fit,
 * which moves the ratio by less than a pixel in a thousand.
 */
export function frameAspect(frame: Pick<Frame, 'width' | 'height'>): string {
  const { w, h } = lowestTerms(frame.width, frame.height);
  const scale = Math.max(w, h) / MAX_RATIO_PART;
  if (scale <= 1) {
    return `${String(w)}:${String(h)}`;
  }
  return `${String(Math.max(1, Math.round(w / scale)))}:${String(Math.max(1, Math.round(h / scale)))}`;
}

/**
 * The part both refine requests share: img2img from `frame` at the detail profile as a new version of it (`asVersion`), in its own
 * project and thread, at its aspect. On its own it is «Деталізувати» of a picture from outside: that has no prompt or model,
 * so the panel's stand in with its style chip, the studio draws the seed and nothing else of the panel goes along.
 */
export function detailRequest(
  frame: Pick<Frame, 'id' | 'projectId' | 'threadId' | 'width' | 'height'>,
  { model, prompt, style }: Pick<GenerationRequest, 'model' | 'prompt' | 'style'>,
  mode: string,
  profile: string = REFINE_PROFILE,
): GenerationRequest {
  return {
    projectId: frame.projectId,
    threadId: frame.threadId,
    model,
    mode,
    prompt,
    ...(style === undefined ? {} : { style }),
    profile,
    init: frame.id,
    asVersion: true,
    aspect: frameAspect(frame),
  };
}

/**
 * The `generate.submit` request of «Деталізувати»: the frame's own prompt, style, negative, seed,
 * LoRAs, img2img from the frame at the detail profile. It goes to the frame's own
 * project and thread, so it works from «Обране» too. It names the frame's aspect (the same the
 * core would take from the init), so the turn carries it and the gallery's waiting tile already has
 * the frame's shape: no jump when the frame lands (ui-controls). Only a generated frame has a prompt and
 * a model to refine with (an imported one has neither). It is always a new version of the frame (`asVersion`). `carried`
 * (`carriedBy`) puts the frame's references and named pictures in, as far as the mode takes them.
 */
export function refineRequest(
  frame: GeneratedFrame,
  mode: string,
  profile: string = REFINE_PROFILE,
  carried?: Carried,
): GenerationRequest {
  return {
    ...detailRequest(
      frame,
      {
        model: frame.model,
        prompt: frame.prompt,
        ...(frame.style === undefined ? {} : { style: frame.style }),
      },
      mode,
      profile,
    ),
    ...carriedFields(carried),
    ...ownParts(frame),
  };
}

/**
 * The request of a refine by its plan (`refinePlanOf`), the one builder of the window, `onart run --refine` and MCP: `refineRequest`,
 * or, for a plan that runs over a mask of the whole frame, detail areas over `mask` (the caller made it, `wholeFrameMask`) in the
 * plan's mask mode at the detail profile and the plan's strength.
 */
export function refineRequestOf(
  frame: GeneratedFrame,
  plan: RefinePlan,
  profile: string = REFINE_PROFILE,
  mask?: ImageRef,
): GenerationRequest {
  const { mode, carried, whole } = plan;
  if (whole === undefined || mask === undefined) {
    return refineRequest(frame, mode, profile, carried);
  }
  return {
    ...detailAreasRequest(frame, mode, {
      mask,
      ...(whole.strength === undefined ? {} : { strength: whole.strength }),
      carried,
    }),
    profile,
  };
}

/**
 * The model a detail pass of a frame is drawn on when it is not the frame's own: its id, whether it takes a negative, and the LoRAs
 * the request carries (the frame's own LoRAs belong to its own model, so the caller gives the ones fit for this one).
 */
export interface DetailModel {
  readonly model: string;
  readonly negative: boolean;
  readonly loras: readonly { readonly name: string; readonly strength: number }[];
}

/**
 * What a redraw of a frame keeps of its own: its seed, negative, transparency and LoRAs. A redraw on another model than the frame's
 * (`on`) keeps the negative only where that model takes one and carries the LoRAs the caller gives in place of the frame's.
 */
const ownParts = (
  frame: GeneratedFrame,
  on?: DetailModel,
): Pick<GenerationRequest, 'seeds' | 'negative' | 'transparent' | 'loras'> => {
  const loras = on?.loras ?? frame.loras;
  return {
    seeds: [frame.seed],
    ...(frame.negative === '' || on?.negative === false ? {} : { negative: frame.negative }),
    ...(frame.transparent ? { transparent: true } : {}),
    ...(loras.length === 0
      ? {}
      : { loras: loras.map(({ name, strength }) => ({ name, strength })) }),
  };
};

/**
 * The mode a detail pass of painted areas runs in for `model`, found by what its modes take: with edit areas the mode that repaints a
 * masked area, else the image-to-image mode (a model with only the masked one runs there). Null when the model takes no start image
 * for it: the act is then refused.
 */
export function detailAreasModeOf(
  model: ModelInfo | undefined,
  edits: boolean,
  pictures?: FramePictures,
): string | null {
  const modes = model?.modes ?? [];
  const masked = modes.filter((mode) => mode.inputs.init && mode.inputs.mask);
  if (edits) {
    return carrying(masked, pictures, maskModeOf(modes))?.name ?? null;
  }
  const plain = modes.filter((mode) => mode.inputs.init && !mode.inputs.mask);
  const today = initModeOf(modes) ?? maskModeOf(modes);
  return carrying([...plain, ...masked], pictures, today)?.name ?? null;
}

/**
 * The `generate.submit` request of detail areas on a frame: its own prompt (`prompt` replaces it when the mask also holds edit areas
 * that say what to change), style, negative, seed and LoRAs, `init` the frame, `mask` the painted mask (red edit, green detail),
 * `detail` its strength, always a new version of the frame (`asVersion`), in its own project and thread. No shape is asked: the
 * frame keeps its own size. `on` draws the pass on another model than the frame's own (`DetailModel`); the caller found `mode` for it.
 * `areas.carried` (`carriedBy`) puts the frame's references and named pictures into the request, as far as the mode takes them:
 * every area of the pass is redrawn with them (one job, one set of pictures).
 */
export function detailAreasRequest(
  frame: GeneratedFrame,
  mode: string,
  areas: {
    readonly mask: ImageRef;
    readonly strength?: number;
    readonly prompt?: string;
    readonly carried?: Carried;
  },
  on?: DetailModel,
): GenerationRequest {
  return {
    projectId: frame.projectId,
    threadId: frame.threadId,
    model: on?.model ?? frame.model,
    mode,
    prompt: areas.prompt ?? frame.prompt,
    ...(frame.style === undefined ? {} : { style: frame.style }),
    ...carriedFields(areas.carried),
    init: frame.id,
    mask: areas.mask,
    detail: areas.strength === undefined ? {} : { strength: areas.strength },
    asVersion: true,
    ...ownParts(frame, on),
  };
}
