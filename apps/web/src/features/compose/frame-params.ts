import {
  AssetIdSchema,
  FrameIdSchema,
  initModeOf,
  modeEditedFromBase,
  knobsTakenBy,
  ownChoice,
  sameKnobValue,
  tileOf,
} from '@onart/contracts';

import { bentText } from '../../entities/frame/index.ts';
import { assetRef, frameRef, modelSettings } from './draft-logic.ts';
import { defaultProfile } from './profiles.ts';
import { resetSize, settle } from './size.ts';
import { w } from '../../shared/i18n/index.ts';

import type { MaskRef } from '../../entities/frame/index.ts';
import type { DraftRef } from './draft-logic.ts';
import type { LoraSetting } from './profiles.ts';
import type { Size, SizeState } from './size.ts';
import type {
  GeneratedFrame,
  KnobValues,
  LayoutBox,
  ModelInfo,
  ModelLimits,
  ModelModeInfo,
  StoredGenerationRequest,
} from '@onart/contracts';

/**
 * The draft's values that a frame's parameters set (and that «Скасувати» puts back): the model and profile in use, the
 * texts, the references, LoRAs, size and every number of the panel but the count.
 */
export interface DraftParams {
  modelId: string | null;
  /** The built-in profile's name or the saved profile's id; null until a model is chosen. */
  profileKey: string | null;
  prompt: string;
  negative: string;
  negativeOn: boolean;
  /**
   * The style chip: the paragraph every prompt of a series repeats, kept apart from `prompt`. It stays through
   * prompts until taken off; '' means none. Its saved name, when it has one, is looked up by the text (the chip reads the library).
   */
  style: string;
  /** «Прозорий фон»: frames come with alpha; off for a model that cannot; no profile sets or stores it. */
  transparent: boolean;
  refs: DraftRef[];
  /** The first reference is the base of an edit. */
  base: boolean;
  /**
   * The base came from «Застосувати параметри»: the next generation repeats that edit as a card of its own, not as
   * a version of the base. It holds while the first reference is the one the parameters named (`keepBaseApplied`).
   */
  baseApplied: boolean;
  /** The pictures of the model's named inputs (`control`, `style`) by name: frames and imported files, up to what each input takes. A model switch keeps what the new model takes. */
  images: Record<string, DraftRef[]>;
  /**
   * The base is the start image of an image-to-image frame (`pickMode`), where the model also edits from a base; a model with no other
   * use of a picture starts from it always. It goes with the base.
   */
  startImage: boolean;
  /** «Сила зміни» the user moved off the picked mode's own; null: the mode's own (sent only when it departs). */
  strength: number | null;
  /**
   * The area painted on the base («Правити ділянку»): the uploaded mask and the base's size. It belongs to the base: a replaced, removed or
   * switched-off base takes it away (`setRefs`); null: none. A model with no mask mode ignores it.
   */
  mask: MaskRef | null;
  /**
   * The layout boxes drawn on the base (the area editor's «Рамки»), each thing where its box stands; empty: none. Like the area they belong to
   * the base (`setRefs`), and only a mode that takes boxes sends them.
   */
  boxes: LayoutBox[];
  loras: LoraSetting[];
  aspect: string;
  /** The explicit width and height the user set; null: the profile's own size at `aspect`. */
  size: Size | null;
  /** The proportions are locked (the default); unlocked, the sides move freely and no ratio tile is lit. */
  sizeLocked: boolean;
  /** The ratio a locked custom size holds; null: the ratio of `aspect`. */
  sizeRatio: number | null;
  /** «Розмір»: the pixel count of a `sizeBase × sizeBase` square; null: the profile's own `longSide`. */
  sizeBase: number | null;
  /** The base the ratio tiles keep (`SizeState.long`): the long side the sliders set; false: the area. */
  sizeLong: boolean;
  steps: number;
  cfg: number;
  sampler: string | null;
  scheduler: string | null;
  /**
   * The model's own knobs the user moved off their defaults, by name: a value the knob's effective default holds is not
   * kept, so an empty record is a model at its own values. A model switch clears it.
   */
  params: KnobValues;
  /** The seed field: digits, or empty. With `seedFixed` false it shows the seed last used. */
  seed: string;
  seedFixed: boolean;
}

/** What a frame's parameters make of the draft. */
export interface FrameParams {
  /** The values to put into the draft: every field of {@link DraftParams} when the frame's model is there, else the model-free ones. */
  values: Partial<DraftParams>;
  /** The frame's model is among the studio's models; false: only the prompt, the seed and the references were taken. */
  modelFound: boolean;
}

/**
 * Whether the request repainted an area: it had an init image and a mask, in a mode that takes a mask (mode names are open; a mode
 * the model does not list counts as one that does, as `isMaskedFrame` has it). A detail pass has them too, in a mode that takes none:
 * its mask only carries the detail areas, so it is no painted area and never comes back as one.
 */
const isMaskedRequest = (
  request: StoredGenerationRequest,
  modes: readonly ModelModeInfo[] | undefined,
): boolean =>
  request.init !== undefined &&
  request.mask !== undefined &&
  modes?.find((mode) => mode.name === request.mode)?.inputs.mask !== false;

/**
 * The references of a stored request in order: a frame of the gallery or an imported file each. A request that grew from a picture names
 * it as `init` (the base of an area, or a start image `takesInit` says the model takes), so it stands first and the references follow
 * it, as the panel holds them.
 */
function refsOf(
  request: StoredGenerationRequest,
  takesInit: boolean,
  modes: readonly ModelModeInfo[] | undefined,
): DraftRef[] {
  const base =
    (isMaskedRequest(request, modes) || takesInit) && request.init !== undefined
      ? [request.init]
      : [];
  return draftRefsOf([...base, ...(request.refs ?? [])]);
}

/** A frame of the gallery or an imported file as a chip, each id one. */
const draftRefsOf = (ids: readonly string[]): DraftRef[] =>
  ids.flatMap((id) => {
    const frame = FrameIdSchema.safeParse(id);
    const asset = AssetIdSchema.safeParse(id);
    return frame.success ? [frameRef(frame.data)] : asset.success ? [assetRef(asset.data)] : [];
  });

/**
 * The named pictures of a stored request as the panel holds them, every one, as the references come back whatever the model takes: an
 * input the model has no mode for keeps its pictures (its zone draws them dim, `pickMode` reads only the names the model takes).
 */
const imagesOf = (request: StoredGenerationRequest): Record<string, DraftRef[]> =>
  Object.fromEntries(
    Object.entries(request.images ?? {}).flatMap(([name, ids]) => {
      const refs = draftRefsOf(ids);
      return refs.length === 0 ? [] : [[name, refs] as const];
    }),
  );

/**
 * The size the request asked for, as the panel holds it: a ratio tile (at the chosen «Розмір» when it had one), or the exact
 * width × height. A ratio the model does not offer falls back as a model switch does; a model with no size limits has no
 * size row, so it keeps the ratio alone.
 */
function sizeOf(
  request: StoredGenerationRequest,
  info: ModelInfo,
  longSide: number,
  current: string,
): SizeState {
  const asked = request.aspect;
  const aspect = modelSettings(info, {
    aspect: typeof asked === 'string' ? asked : current,
    negativeOn: false,
    transparent: false,
  }).aspect;
  if (info.limits === undefined) {
    return resetSize(aspect);
  }
  const context = { limits: info.limits, longSide };
  if (asked !== undefined && typeof asked === 'object') {
    return exactSizeState(
      { width: asked.width, height: asked.height },
      { limits: info.limits, aspects: info.aspects },
      aspect,
      longSide,
    );
  }
  return settle(resetSize(aspect, request.size ?? null), context);
}

/**
 * The size state of an exact width × height as the panel holds it (a frame made at that size, an agent's `window fill`): the ratio tile
 * the shape matches, else the held ratio of the sides; locked, the sides as the long side. `aspect` is the tile kept when none matches.
 */
export function exactSizeState(
  size: Size,
  { limits, aspects }: { limits: ModelLimits; aspects: readonly string[] },
  aspect: string,
  longSide: number,
): SizeState {
  const tile = tileOf(size, aspects, limits);
  const ratio = tile === undefined ? size.width / size.height : null;
  return settle(
    { aspect: tile ?? aspect, size, locked: true, ratio, base: null, long: true },
    { limits, longSide },
  );
}

/** `chosen` when the model offers it, else the model's own first choice. */
const offered = (
  info: ModelInfo,
  kind: 'sampler' | 'scheduler',
  chosen: string | undefined,
): string | null =>
  chosen !== undefined && (kind === 'sampler' ? info.samplers : info.schedulers).includes(chosen)
    ? chosen
    : ownChoice(info, kind);

/**
 * The knobs a frame was made with, as the panel holds them: the frame's departures from the graph's own values over the graph's, kept
 * where they differ from what the model offers now (its effective default, which the user's `models.params` may have moved); a knob
 * the model no longer has, or whose value it no longer takes, is left.
 */
function knobsOf(info: ModelInfo, frame: GeneratedFrame): KnobValues {
  const made = knobsTakenBy(info, frame.params) ?? {};
  const asked = (info.knobs ?? []).flatMap((knob) => {
    const value = made[knob.name] ?? knob.recommended;
    return sameKnobValue(knob, value, knob.default) ? [] : [[knob.name, value] as const];
  });
  return Object.fromEntries(asked);
}

/** What the toast of «Застосувати параметри» says: the parameters are in the panel; `bent`: a knob of the frame the model no longer takes was left out. */
export function appliedText(bent = false): string {
  const text = w().web.features.compose.paramsApplied;
  return bent ? `${text}. ${bentText()}` : text;
}

/** The painted area of an inpainting request (an uploaded mask file) with the base's size, which the frame has; null for any other request. */
function maskOf(
  request: StoredGenerationRequest,
  frame: GeneratedFrame,
  modes: readonly ModelModeInfo[] | undefined,
): MaskRef | null {
  const id = AssetIdSchema.safeParse(request.mask);
  return isMaskedRequest(request, modes) && id.success
    ? { id: id.data, width: frame.width, height: frame.height }
    : null;
}

/**
 * The pictures a frame grew from, as the panel holds them: the references (the source first), whether the first is the base (an edit, a
 * start image or an area: the next press makes the frame again, so it counts as applied), the start image with its strength, and the area.
 * A source picture comes back only where the model has a mode that starts from one.
 */
function picturesOf(
  frame: GeneratedFrame,
  request: StoredGenerationRequest,
  info: ModelInfo | undefined,
): Partial<DraftParams> {
  const modes = info?.modes;
  const takesInit = modes !== undefined && initModeOf(modes) !== undefined;
  const refs = refsOf(request, takesInit, modes);
  const mask = maskOf(request, frame, modes);
  const start = takesInit && request.init !== undefined && mask === null;
  const base =
    refs.length > 0 && (modeEditedFromBase(request.mode, modes) || mask !== null || start);
  return {
    refs,
    base,
    baseApplied: base,
    images: imagesOf(request),
    startImage: start,
    strength: start ? (request.strength ?? null) : null,
    mask,
    // the boxes of an edit come back with the base they were drawn on
    boxes: base ? (request.boxes ?? []) : [],
  };
}

/**
 * The draft of the frame's parameters («Застосувати параметри»): the frame's own prompt, style (none: the chip goes off), negative, profile, steps,
 * CFG, sampler, the model's own knobs, LoRAs with strengths, the references and the seed (shown, not fixed: a same-seed reference deep-fries the
 * frame; the user fixes it by hand) with the size and transparency of its stored
 * `request`, which carries what the sidecar does not (a ratio or an exact size as it was asked for, the references' ids).
 * A frame that grew from a source picture (`request.init`: a start image, «Деталізувати», an area) brings it back as the base, first, with its
 * strength (`strength`, `startImage`) and, for an area, its painted area, so the next press makes the frame again; a model with no mode that
 * takes a start image leaves it out.
 * Count and everything else stay. `current` is what the draft holds now (an edit's request has no ratio, so the draft's own stays).
 * With no `info` (the model is gone) only what needs no model is taken: the prompt, the references and the seed.
 */
export function paramsOfFrame(
  frame: GeneratedFrame,
  request: StoredGenerationRequest,
  info: ModelInfo | undefined,
  current: { aspect: string },
): FrameParams {
  const free: Partial<DraftParams> = {
    prompt: frame.prompt,
    style: frame.style ?? '',
    ...picturesOf(frame, request, info),
    seed: String(frame.seed),
    seedFixed: false,
  };
  if (info === undefined) {
    return { values: free, modelFound: false };
  }
  const profile = info.profiles.find((one) => one.name === frame.profile) ?? defaultProfile(info);
  const negative = request.negative ?? '';
  // a request that says «no negative» (an empty one) opens the field empty: the built-in one would come back otherwise
  const taken = info.supports.negative && (negative.trim() !== '' || request.negative === '');
  const size = sizeOf(request, info, profile.longSide, current.aspect);
  return {
    modelFound: true,
    values: {
      ...free,
      modelId: info.id,
      profileKey: profile.name,
      negative: taken ? negative : '',
      negativeOn: taken,
      transparent: info.supports.transparent && request.transparent === true,
      loras: info.supports.loras
        ? frame.loras.map(({ name, strength }) => ({ name, strength }))
        : [],
      aspect: size.aspect,
      size: size.size,
      sizeLocked: size.locked,
      sizeRatio: size.ratio,
      sizeBase: size.base,
      sizeLong: size.long,
      steps: frame.steps,
      cfg: frame.cfg,
      sampler: offered(info, 'sampler', frame.sampler),
      scheduler: offered(info, 'scheduler', frame.scheduler),
      params: knobsOf(info, frame),
    },
  };
}

/** A plain copy of a draft value (the draft's arrays and objects are reactive; the copy stays what it was). */
function copyOf(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(copyOf);
  }
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, copyOf(one)]))
    : value;
}

/** The draft's values under `keys`, copied: what «Скасувати» puts back after the parameters were applied. */
export function snapshotParams<T extends object>(draft: T, keys: readonly (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  for (const key of keys) {
    Object.assign(out, { [key]: copyOf(draft[key]) });
  }
  return out;
}
