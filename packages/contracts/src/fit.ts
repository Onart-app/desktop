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

/**
 * The one fit judgement of the studio, pure. With `B` = the GPU's total − {@link VRAM_RESERVE_MB} and `R` =
 * {@link ramSpillMb} (half the RAM): `full` when the need is at most `B`, `partial` when it is at most `B + R`, `none`
 * beyond, and `unknown` when the GPU or the need is not known (or the need is negative). The diffusion model's own VRAM is
 * not subtracted: the GPU lease frees it before an LLM call.
 */
export function fitTier(input: FitInput): FitTier {
  const { needMb, gpuTotalMb, ramTotalMb } = input;
  if (!known(needMb) || needMb < 0 || !known(gpuTotalMb) || gpuTotalMb <= 0) {
    return 'unknown';
  }
  const vram = gpuTotalMb - VRAM_RESERVE_MB;
  if (needMb <= vram) {
    return 'full';
  }
  return needMb <= vram + ramSpillMb(ramTotalMb) ? 'partial' : 'none';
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
