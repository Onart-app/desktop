import { initModeOf, maskModeOf } from './model-info.ts';

import type { Frame, GeneratedFrame } from './frame.ts';
import type { ModelInfo } from './model-info.ts';
import type { GenerationRequest, ImageRef } from './request.ts';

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
 * The mode «Деталізувати» runs in for `model`: its image-to-image mode (`initModeOf`: an init image, no mask, no references
 * needed), provided the model has the profile it refines at. Null when the model cannot (the action is then hidden).
 */
export function refineModeOf(model: ModelInfo | undefined): string | null {
  const profile = refineProfileOf(model);
  if (model?.profiles.some((item) => item.name === profile) !== true) {
    return null;
  }
  return initModeOf(model.modes)?.name ?? null;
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
 * a model to refine with (an imported one has neither). It is always a new version of the frame (`asVersion`).
 */
export function refineRequest(
  frame: GeneratedFrame,
  mode: string,
  profile: string = REFINE_PROFILE,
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
    ...ownParts(frame),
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
export function detailAreasModeOf(model: ModelInfo | undefined, edits: boolean): string | null {
  const modes = model?.modes ?? [];
  const mode = edits ? maskModeOf(modes) : (initModeOf(modes) ?? maskModeOf(modes));
  return mode?.name ?? null;
}

/**
 * The `generate.submit` request of detail areas on a frame: its own prompt (`prompt` replaces it when the mask also holds edit areas
 * that say what to change), style, negative, seed and LoRAs, `init` the frame, `mask` the painted mask (red edit, green detail),
 * `detail` its strength, always a new version of the frame (`asVersion`), in its own project and thread. No shape is asked: the
 * frame keeps its own size. `on` draws the pass on another model than the frame's own (`DetailModel`); the caller found `mode` for it.
 */
export function detailAreasRequest(
  frame: GeneratedFrame,
  mode: string,
  areas: { readonly mask: ImageRef; readonly strength?: number; readonly prompt?: string },
  on?: DetailModel,
): GenerationRequest {
  return {
    projectId: frame.projectId,
    threadId: frame.threadId,
    model: on?.model ?? frame.model,
    mode,
    prompt: areas.prompt ?? frame.prompt,
    ...(frame.style === undefined ? {} : { style: frame.style }),
    init: frame.id,
    mask: areas.mask,
    detail: areas.strength === undefined ? {} : { strength: areas.strength },
    asVersion: true,
    ...ownParts(frame, on),
  };
}
