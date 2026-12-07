import { knobChanges, knobsRefusedBy, sideBounds } from '@onart/contracts';

import { exactSizeState } from './frame-params.ts';
import { LORA_STRENGTH } from './loras.ts';
import { moveSide, pressTile, resetSize, settle } from './size.ts';

import type { DraftWrite } from './draft-store.ts';
import type { SizeState } from './size.ts';
import type { KnobValues, ModelInfo, ModelLimits, UiFill } from '@onart/contracts';

/** What an agent's fill needs to know of the panel after its model and profile are in place. */
export interface FillContext {
  /** The model the panel stands on. */
  info: ModelInfo;
  /** The standing profile's own long side (the size math's context). */
  longSide: number;
  /** The size as the panel holds it now. */
  size: SizeState;
  /** The model's own knobs the panel holds now. */
  params: KnobValues;
}

/** What the plain fields of a fill make of the draft, or why the panel cannot take them. */
export type FillEdits = { values: DraftWrite } | { refused: string };

const refuse = (refused: string): { refused: string } => ({ refused });

/** The fields of a fill that are copied into the draft as they are. */
const COPIED = ['count', 'steps', 'cfg', 'sampler', 'scheduler', 'transparent'] as const;

/** Why the size fields of a fill do not fit the model, or null. */
function sizeRefusal(fill: UiFill, info: ModelInfo): string | null {
  if (fill.aspect !== undefined && !info.aspects.includes(fill.aspect)) {
    return `aspect ${fill.aspect} is not offered by ${info.id}; offered: ${info.aspects.join(', ')}`;
  }
  if (info.limits === undefined) {
    const exact = fill.size !== undefined || fill.width !== undefined || fill.height !== undefined;
    return exact ? `${info.id} has no size of its own to set; only the aspect` : null;
  }
  const bounds = sideBounds(info.limits);
  const outside = [fill.width, fill.height].some(
    (side) => side !== undefined && (side < bounds.min || side > bounds.max),
  );
  if (outside) {
    return `a side must be ${String(bounds.min)}..${String(bounds.max)} px for ${info.id}`;
  }
  const { maxPixels } = info.limits;
  return maxPixels !== undefined && (fill.width ?? 0) * (fill.height ?? 0) > maxPixels
    ? `a frame must hold at most ${String(maxPixels)} px for ${info.id}`
    : null;
}

/** The state after the sides a fill names: both are an exact size, one moves its side at the held ratio. */
function withSides(next: SizeState, fill: UiFill, at: FillContext, limits: ModelLimits): SizeState {
  const { width, height } = fill;
  if (width !== undefined && height !== undefined) {
    return exactSizeState(
      { width, height },
      { limits, aspects: at.info.aspects },
      next.aspect,
      at.longSide,
    );
  }
  const context = { limits, longSide: at.longSide };
  if (width !== undefined) {
    return moveSide(next, context, 'width', width);
  }
  return height === undefined ? next : moveSide(next, context, 'height', height);
}

/** The size state a fill makes (aspect, «Розмір», then width and height), or null when it names no size field. */
function sizeFrom(fill: UiFill, at: FillContext): SizeState | null {
  const { aspect, size, width, height } = fill;
  if (aspect === undefined && size === undefined && width === undefined && height === undefined) {
    return null;
  }
  const { limits } = at.info;
  if (limits === undefined) {
    return resetSize(aspect ?? at.size.aspect);
  }
  const context = { limits, longSide: at.longSide };
  const shaped = aspect === undefined ? at.size : pressTile(at.size, context, aspect);
  const sized = size === undefined ? shaped : settle(resetSize(shaped.aspect, size), context);
  return withSides(sized, fill, at, limits);
}

/** The size state as the draft's fields. */
const sizeFields = (state: SizeState): DraftWrite => ({
  aspect: state.aspect,
  size: state.size === null ? null : { ...state.size },
  sizeLocked: state.locked,
  sizeRatio: state.ratio,
  sizeBase: state.base,
  sizeLong: state.long,
  ratioPicked: true,
});

/** Why the sampler or scheduler a fill names is not the model's, or null. */
function pickRefusal(fill: UiFill, info: ModelInfo): string | null {
  const picks = [
    ['sampler', fill.sampler, info.samplers],
    ['scheduler', fill.scheduler, info.schedulers],
  ] as const;
  for (const [kind, chosen, list] of picks) {
    if (chosen !== undefined && !list.includes(chosen)) {
      return `${kind} ${chosen} is not offered by ${info.id}; offered: ${list.join(', ')}`;
    }
  }
  return null;
}

/** Why the model cannot take a field of a fill it names (steps, knobs, LoRAs, transparency), or null. */
function capabilityRefusal(fill: UiFill, info: ModelInfo): string | null {
  const unknown = knobsRefusedBy(info, fill.params);
  const outside =
    fill.steps !== undefined && (fill.steps < info.steps.min || fill.steps > info.steps.max);
  const checks: [boolean, string][] = [
    [
      unknown.length > 0,
      `${info.id} takes no parameter ${unknown.join(', ')}; see onart models ${info.id}`,
    ],
    [(fill.loras?.length ?? 0) > 0 && !info.supports.loras, `${info.id} takes no LoRA`],
    [
      fill.transparent === true && !info.supports.transparent,
      `${info.id} cannot make a transparent background`,
    ],
    [outside, `steps must be ${String(info.steps.min)}..${String(info.steps.max)} for ${info.id}`],
  ];
  return checks.find(([failed]) => failed)?.[1] ?? null;
}

/**
 * The plain fields of a `window fill` as the draft's values (pure): size, count, seed, steps, CFG, sampler, scheduler, the model's own knobs,
 * LoRAs and transparency, judged against `at.info`. Nothing is written; a field the model cannot take refuses the whole fill with the
 * words an agent can act on, so the panel is never left half filled.
 */
export function fillEdits(fill: UiFill, at: FillContext): FillEdits {
  const refused =
    pickRefusal(fill, at.info) ?? capabilityRefusal(fill, at.info) ?? sizeRefusal(fill, at.info);
  if (refused !== null) {
    return refuse(refused);
  }
  const size = sizeFrom(fill, at);
  const values: DraftWrite = size === null ? {} : sizeFields(size);
  for (const key of COPIED) {
    if (fill[key] !== undefined) {
      Object.assign(values, { [key]: fill[key] });
    }
  }
  if (fill.seed !== undefined) {
    Object.assign(values, { seed: fill.seed, seedFixed: true });
  }
  if (fill.params !== undefined) {
    values.params = knobChanges(at.info, { ...at.params, ...fill.params }) ?? {};
  }
  if (fill.loras !== undefined) {
    values.loras = fill.loras.map(({ name, strength }) => ({
      name,
      strength: strength ?? LORA_STRENGTH.start,
    }));
  }
  return { values };
}
