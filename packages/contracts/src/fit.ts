import { z } from 'zod';

/**
 * How a model of a given memory need fits this PC: `full` fits the GPU's
 * memory, `partial` fits the GPU and the RAM together (works, slowly), `none` fits neither, `unknown` cannot be judged
 * (no GPU reading or no size).
 */
export const FIT_TIERS = ['full', 'partial', 'none', 'unknown'] as const;
/** One fit tier. */
export const FitTierSchema = z.enum(FIT_TIERS);
/** How a model fits this PC. */
export type FitTier = z.infer<typeof FitTierSchema>;

/** The GPU memory kept for the desktop and the driver, in MiB: the budget is the GPU's total minus this. */
export const VRAM_RESERVE_MB = 1536;

/** What {@link fitTier} judges. Every figure is in MiB; a missing or unusable one reads as not known. */
export interface FitInput {
  /** The model's memory need: weights, projector, KV cache and headroom. */
  readonly needMb: number | null | undefined;
  /** The GPU's total memory from the GPU probe; null when there is no reading. */
  readonly gpuTotalMb: number | null | undefined;
  /** The PC's total RAM from the memory probe; null counts as no spill room. */
  readonly ramTotalMb: number | null | undefined;
}

const known = (value: number | null | undefined): value is number =>
  value !== null && value !== undefined && Number.isFinite(value);

/**
 * The RAM a model that does not fit the GPU may spill into, in MiB: half the PC's total RAM (the other half stays for the
 * system and the studio), with no fixed cap; 0 when the RAM is not known or empty. The one owner of this formula: the fit
 * judgement and its tooltip both read it.
 */
export function ramSpillMb(ramTotalMb: number | null | undefined): number {
  return known(ramTotalMb) && ramTotalMb > 0 ? ramTotalMb / 2 : 0;
}

/** Where a model's need falls: the card's reserve and budget, the part in VRAM, the RAM room and the part in it, and what fits neither. MiB. */
export interface FitSplit {
  /** What the card keeps for the desktop and the driver: {@link VRAM_RESERVE_MB}, or the whole card when it is smaller. */
  readonly reserveMb: number;
  /** What the card gives the model: its total less the reserve. */
  readonly budgetMb: number;
  /** The part of the need that sits in VRAM. */
  readonly vramNeedMb: number;
  /** The RAM the model may spill into ({@link ramSpillMb}). */
  readonly ramRoomMb: number;
  /** The part of the need that sits in RAM. */
  readonly ramNeedMb: number;
  /** What fits neither memory. */
  readonly shortMb: number;
}

/**
 * Splits a need over the card and the RAM: the VRAM takes what its budget holds, the RAM what is left up to its room, the rest is
 * short. The one place that divides a need; {@link fitTier} reads its answer and the fit card draws its bars from it, so the tier
 * and the bars cannot disagree. The figures must be known and non-negative (a caller judges that first, as `fitTier` does).
 */
export function fitSplit(input: {
  readonly needMb: number;
  readonly gpuTotalMb: number;
  readonly ramTotalMb: number | null | undefined;
}): FitSplit {
  const { needMb, gpuTotalMb } = input;
  const reserveMb = Math.min(VRAM_RESERVE_MB, gpuTotalMb);
  const budgetMb = gpuTotalMb - reserveMb;
  const vramNeedMb = Math.min(needMb, budgetMb);
  const ramRoomMb = ramSpillMb(input.ramTotalMb);
  const ramNeedMb = Math.min(needMb - vramNeedMb, ramRoomMb);
  return {
    reserveMb,
    budgetMb,
    vramNeedMb,
    ramRoomMb,
    ramNeedMb,
    shortMb: needMb - vramNeedMb - ramNeedMb,
  };
}

/**
 * The one fit judgement of the studio, pure, read off {@link fitSplit}: `full` when the card's budget (its total less
 * {@link VRAM_RESERVE_MB}) holds the need, `partial` when the RAM room ({@link ramSpillMb}, half the RAM) takes the rest, `none`
 * beyond, and `unknown` when the GPU or the need is not known (or the need is negative). The diffusion model's own VRAM is
 * not subtracted: the GPU lease frees it before an LLM call.
 */
export function fitTier(input: FitInput): FitTier {
  const { needMb, gpuTotalMb, ramTotalMb } = input;
  if (!known(needMb) || needMb < 0 || !known(gpuTotalMb) || gpuTotalMb <= 0) {
    return 'unknown';
  }
  const split = fitSplit({ needMb, gpuTotalMb, ramTotalMb });
  if (split.shortMb > 0) {
    return 'none';
  }
  return split.ramNeedMb > 0 ? 'partial' : 'full';
}

/**
 * The colour of a tier's mark in a catalog: green fits the GPU, yellow fits GPU and RAM together, red fits
 * neither. A tier that cannot be judged has no mark.
 */
export type FitMark = 'green' | 'yellow' | 'red';

const MARKS: Readonly<Record<FitTier, FitMark | null>> = {
  full: 'green',
  partial: 'yellow',
  none: 'red',
  unknown: null,
};

/** The mark of a tier: green, yellow or red, and `null` for `unknown` (no mark is drawn). */
export function fitMark(tier: FitTier): FitMark | null {
  return MARKS[tier];
}

/**
 * Whether the PC can run the model at all («supported» = green or yellow). `unknown` is not supported, but it is
 * not refused either; a catalog decides what to do with it.
 */
export function fitSupported(tier: FitTier): boolean {
  return tier === 'full' || tier === 'partial';
}
