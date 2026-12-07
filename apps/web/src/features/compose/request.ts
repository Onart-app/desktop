import {
  editsFromBase,
  FrameIdSchema,
  knobsOfMode,
  modeTakesLoras,
  profileDifferences,
  promptOptional,
} from '@onart/contracts';

import {
  baseOn,
  followsRef,
  growsFromPicture,
  heldNames,
  ownStrength,
  pickMode,
  usesMask,
} from './mode.ts';
import { requestSizeOf } from './size.ts';
import { maskRunsDefaults } from '../../entities/frame/index.ts';

import type { MaskRef } from '../../entities/frame/index.ts';
import type { ModeChoice } from './mode.ts';
import type { LoraSetting, ProfileChoice } from './profiles.ts';
import type { Size, SizeState } from './size.ts';
import type {
  AssetId,
  FrameId,
  GenerationRequest,
  KnobValues,
  LayoutBox,
  ModelInfo,
  ProjectId,
  ThreadId,
} from '@onart/contracts';

/** The author of everything made in the panel. */
export const USER_AUTHOR = 'user';

/** What the panel holds, as plain values (a snapshot of the draft store). */
export interface DraftSnapshot {
  prompt: string;
  negative: string;
  negativeOn: boolean;
  /** The style chip's paragraph; '' or blank: none. */
  style: string;
  /** «Прозорий фон»: sent only when on and the model supports it. */
  transparent: boolean;
  /** The references in order, frames and imported assets. */
  refs: readonly (FrameId | AssetId)[];
  /** The first reference is the base of an edit. */
  base: boolean;
  /** The base came from «Застосувати параметри»: the edit is a new card, not a version of the base. */
  baseApplied: boolean;
  /** The pictures of the named inputs by name, frames and imported assets (`DraftParams.images`); absent: none. */
  images?: Readonly<Record<string, readonly (FrameId | AssetId)[]>>;
  /** The base is the start image of an image-to-image frame, where the model also edits from a base. Absent: it is not. */
  startImage?: boolean;
  /** «Сила зміни»: sent only when it departs from the picked mode's own. Absent or null: the mode's own. */
  strength?: number | null;
  /** The area painted on the base (the mask file): sent with a mode that takes one, ignored by a model with none. Absent or null: none. */
  mask?: MaskRef | null;
  /** The layout boxes drawn on the base: sent with a mode that takes boxes (as many as it takes), ignored by any other. Absent or empty: none. */
  boxes?: readonly LayoutBox[];
  loras: readonly LoraSetting[];
  aspect: string;
  /** The explicit width and height; null or absent: the ratio `aspect` goes (at `sizeBase` when set). */
  size?: Size | null;
  /** «Розмір» the user chose; null or absent: the profile's own. */
  sizeBase?: number | null;
  count: number;
  steps: number;
  cfg: number;
  sampler: string | null;
  scheduler: string | null;
  /** The model's own knobs the user moved off their defaults (`DraftParams.params`); `profileDifferences` keeps what the model takes. */
  params?: Readonly<KnobValues>;
  /** The seed field: digits, or empty. */
  seed: string;
  seedFixed: boolean;
  /** In an edit the user chose a shape (`shapeChosen`): the request carries it; absent: the base's own proportion. */
  shaped?: boolean;
}

/** Where the request goes and what it is built from. */
export interface RequestContext {
  info: ModelInfo;
  choice: ProfileChoice;
  projectId: ProjectId;
  threadId: ThreadId;
}

/** Whether one press makes one frame of each prompt whatever the count: the draft edits its base (the button reads «Змінити»), and an edit is made once. */
export const makesOneFrame = (draft: Pick<DraftSnapshot, 'base'>): boolean => draft.base;

/** The frames each prompt of a press makes: one in an edit ({@link makesOneFrame}), else the count; the draft keeps its count either way. */
export const framesPerPrompt = (draft: Pick<DraftSnapshot, 'base' | 'count'>): number =>
  makesOneFrame(draft) ? 1 : draft.count;

/** The seeds of the request: a fixed seed and the ones after it, else random ones the studio draws; as many as {@link framesPerPrompt}. */
function seedsOf(draft: DraftSnapshot): GenerationRequest['seeds'] {
  const count = framesPerPrompt(draft);
  const fixed = Number(draft.seed);
  if (draft.seedFixed && draft.seed !== '' && Number.isSafeInteger(fixed + count)) {
    return count === 1 ? [fixed] : { from: fixed, to: fixed + count - 1 };
  }
  return { count };
}

/** The negative prompt that goes with the request: the model takes one, the section is open and it has text. */
function negativeOf(draft: DraftSnapshot, info: ModelInfo): string | null {
  const text = draft.negative.trim();
  return info.supports.negative && draft.negativeOn && text !== '' ? text : null;
}

/**
 * The negative field of the request: its text, an empty one when the section is open and left empty (it says «no negative», so a
 * model's built-in one does not come back), nothing while the section is closed (the model's own applies).
 */
function negativeField(
  draft: DraftSnapshot,
  info: ModelInfo,
  text: string | null,
): { negative?: string } {
  if (text !== null) {
    return { negative: text };
  }
  return info.supports.negative && draft.negativeOn ? { negative: '' } : {};
}

/** `transparent: true` only when it is on and the model can; nothing otherwise. */
function transparentOf(draft: DraftSnapshot, info: ModelInfo): { transparent?: true } {
  return info.supports.transparent && draft.transparent ? { transparent: true } : {};
}

/**
 * The request's `aspect` and `size` for a size state: the ratio while the size is the profile's own, the ratio with the
 * chosen «Розмір» as `size`, or the explicit size on screen once the user moved a slider; a model without `limits` has
 * neither sliders nor «Розмір», so it gets the ratio alone. In an edit (`fromRef`) the proportion is the first ref's until
 * the user chooses a shape (`shaped`): the request then carries no `aspect` and «Розмір», the area, goes alone; once shaped
 * it carries the shape as outside an edit, and the adapter samples on a latent of that size. The panel's size preview
 * (`generate.size`) asks with the same fields, so it cannot differ from the request.
 */
export function requestSize(
  state: Pick<SizeState, 'aspect' | 'size' | 'base'>,
  info: ModelInfo,
  fromRef: boolean,
  shaped = false,
): Pick<GenerationRequest, 'aspect' | 'size'> {
  if (fromRef && !shaped) {
    return state.base === null ? {} : { size: state.base };
  }
  if (info.limits === undefined) {
    return { aspect: state.aspect };
  }
  return requestSizeOf(state, info.limits);
}

/**
 * The size fields of the request for the draft: the ratio, «Розмір» or the explicit size; in an edit with no shape chosen «Розмір» alone;
 * with a painted area none, the frame being the base's own size.
 */
const sizeFields = (draft: DraftSnapshot, info: ModelInfo, picked: ModeChoice) =>
  usesMask(picked)
    ? {}
    : requestSize(
        { aspect: draft.aspect, size: draft.size ?? null, base: draft.sizeBase ?? null },
        info,
        followsRef(picked),
        draft.shaped === true,
      );

/**
 * `asVersion: true` for an edit from a base the user chose: the base is the first reference and a frame of the
 * gallery, and the mode picked is the one that edits from a base, grows from it (a start image, an area) (a model with none runs a plain reference generation). A base
 * «Застосувати параметри» brought repeats a past edit, so it is a card of its own; a plain reference is no base.
 */
function versionFlag(
  draft: DraftSnapshot,
  base: boolean,
  refs: readonly string[],
  picked: ModeChoice,
): { asVersion?: true } {
  const first = refs[0];
  return base &&
    (editsFromBase(picked.mode) || growsFromPicture(picked)) &&
    !draft.baseApplied &&
    first !== undefined &&
    FrameIdSchema.safeParse(first).success
    ? { asVersion: true }
    : {};
}

/**
 * A mode that grows from a picture makes the base the init image of the request, with the painted area as its mask where the mode takes one,
 * and the other references follow it; any other mode takes the references as they are.
 */
function areaOf(
  draft: DraftSnapshot,
  picked: ModeChoice,
  used: (FrameId | AssetId)[],
): {
  area: { init: FrameId | AssetId; mask?: AssetId } | null;
  refs: (FrameId | AssetId)[];
} {
  const [first, ...others] = used;
  const mask = draft.mask ?? null;
  if (!growsFromPicture(picked) || first === undefined) {
    return { area: null, refs: used };
  }
  if (!usesMask(picked)) {
    return { area: { init: first }, refs: others };
  }
  return mask === null
    ? { area: null, refs: used }
    : { area: { init: first, mask: mask.id }, refs: others };
}

/** Whether the request runs a mask whose remove or fix areas take their kind's default text (core resolves it), so no prompt is needed. */
function runsDefaults(mask: MaskRef | null | undefined, area: { mask?: AssetId } | null): boolean {
  return area?.mask !== undefined && mask != null && maskRunsDefaults(mask);
}

/**
 * The remove pass of a painted mask that holds remove areas: sent with the mask itself and never with a text (the studio resolves the kind's
 * default, or the request's prompt where the mask has no fix area).
 */
function removeOf(
  mask: MaskRef | null | undefined,
  area: { mask?: AssetId } | null,
): Pick<GenerationRequest, 'remove'> {
  return mask?.remove === undefined || area?.mask === undefined ? {} : { remove: {} };
}

/**
 * The detail pass of a painted mask that holds detail areas next to its edit ones: sent with the mask itself, its strength only where the user
 * set it («Авто» names none: the studio picks by each area's size, `DETAIL_STRENGTH`).
 */
function detailOf(
  mask: MaskRef | null | undefined,
  area: { mask?: AssetId } | null,
): Pick<GenerationRequest, 'detail'> {
  if (mask?.detail === undefined || area?.mask === undefined) {
    return {};
  }
  const { strength } = mask.detail;
  return { detail: strength === undefined ? {} : { strength } };
}

/** The request's `boxes`: the draft's layout boxes where the picked mode takes boxes, the first as many as it takes; nothing otherwise. */
function boxesOf(draft: DraftSnapshot, picked: ModeChoice): Pick<GenerationRequest, 'boxes'> {
  const limit = picked.mode.boxes ?? 0;
  const held = (draft.boxes ?? []).slice(0, limit);
  return held.length === 0 ? {} : { boxes: held.map((box) => ({ ...box })) };
}

/** The request's `images`: the draft's pictures of the inputs the picked mode declares, as many as each takes; nothing when none. */
function namedImagesOf(
  draft: DraftSnapshot,
  picked: ModeChoice,
): Pick<GenerationRequest, 'images'> {
  const held = (picked.mode.inputs.images ?? []).flatMap(({ name, max }) => {
    const list = (draft.images?.[name] ?? []).slice(0, max);
    return list.length === 0 ? [] : [[name, list] as const];
  });
  return held.length === 0 ? {} : { images: Object.fromEntries(held.map(([n, l]) => [n, [...l]])) };
}

/** «Сила зміни» of a mode that takes one: sent only when the user moved it off the mode's own. */
function strengthOf(draft: DraftSnapshot, picked: ModeChoice): { strength?: number } {
  const own = ownStrength(picked);
  const asked = draft.strength ?? null;
  return own !== undefined && asked !== null && asked !== own ? { strength: asked } : {};
}

/**
 * Turns the panel into the request `generate.submit` takes, or `null` while there is
 * no prompt (the press shakes the button instead). The request names the built-in profile the choice is
 * based on and the mode the references pick; the style chip's text rides as `style`, apart from the prompt; the negative prompt, LoRAs and references go
 * only to a model that takes them, references only as many as the mode uses. The size goes as the ratio while
 * it is the profile's own, as the ratio with `size` once the user chose a «Розмір», as `{ width, height }` once he moved a
 * slider; an edit gets «Розмір» alone, its proportion being the first ref's, until the user chooses a shape (a model without `limits` has neither).
 */
export function buildRequest(
  draft: DraftSnapshot,
  context: RequestContext,
): GenerationRequest | null {
  const { info, choice } = context;
  const prompt = draft.prompt.trim();
  const style = draft.style.trim();
  const picked = pickMode(info, draft.refs.length, draft.base, {
    masked: (draft.mask ?? null) !== null,
    start: draft.startImage === true,
    names: heldNames(draft.images ?? {}),
  });
  if (picked === null) {
    return null;
  }
  const used = draft.refs.slice(0, picked.used);
  const { area, refs } = areaOf(draft, picked, used);
  if (prompt === '' && !promptOptional(picked.mode) && !runsDefaults(draft.mask, area)) {
    return null;
  }
  const negative = negativeOf(draft, info);
  // only the knobs the picked mode has are sent: a value held for a mode that lacks one stays in the draft
  const advanced = profileDifferences(
    draft,
    choice.base,
    { ...info, knobs: knobsOfMode(info, picked.mode) },
    negative !== null,
  );
  return {
    ...versionFlag(draft, baseOn(info, draft.base), used, picked),
    projectId: context.projectId,
    threadId: context.threadId,
    author: USER_AUTHOR,
    model: info.id,
    mode: picked.mode.name,
    prompt,
    profile: choice.base.name,
    ...sizeFields(draft, info, picked),
    seeds: seedsOf(draft),
    ...negativeField(draft, info, negative),
    ...(style === '' ? {} : { style }),
    ...area,
    ...removeOf(draft.mask, area),
    ...detailOf(draft.mask, area),
    ...strengthOf(draft, picked),
    ...(refs.length === 0 ? {} : { refs }),
    ...boxesOf(draft, picked),
    ...namedImagesOf(draft, picked),
    ...(Object.keys(advanced).length > 0 ? { advanced } : {}),
    ...transparentOf(draft, info),
    ...(modeTakesLoras(info, picked.mode) && draft.loras.length > 0
      ? { loras: draft.loras.map(({ name, strength }) => ({ name, strength })) }
      : {}),
  };
}
