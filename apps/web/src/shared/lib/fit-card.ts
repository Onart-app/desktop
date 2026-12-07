import { ramSpillMb, VRAM_RESERVE_MB } from '@onart/contracts';
import { UNIT } from '@onart/i18n';

import { f, w } from '../i18n/index.ts';

import type { FitTier } from '@onart/contracts';

const MIB = 1024 ** 2;

const fit = () => w().web.shared.lib.fitWords;

/** A size in GiB, a whole number without its decimal zero («32GB», «10,5GB»). */
const gb = (mb: number): string =>
  f()
    .gb(mb * MIB)
    .replace(/[.,]0GB$/, UNIT.gb);

/** The PC's memory a judgement was made against: the GPU's total and the RAM, each null with no reading (what an answer's `gpu` and `ramMb` say). */
export interface FitReading {
  /** The GPU's total memory in MiB, or null with no reading. */
  gpuTotalMb: number | null;
  /** The PC's RAM in MiB, or null with no reading. */
  ramMb: number | null;
}

/** The reading an answer carries (`gpu` and `ramMb`): what its fits were judged with. */
export const fitReading = (answer: {
  gpu: { totalMb: number } | null;
  ramMb: number | null;
}): FitReading => ({ gpuTotalMb: answer.gpu?.totalMb ?? null, ramMb: answer.ramMb });

/** What a card needs to draw a model against the memory: the set's need and the memory the judgement had (contracts' `fitTier`). */
export interface FitNumbers extends FitReading {
  /** What the files need, in MiB (`needMb` of a catalog row); undefined when it is not known. */
  needMb: number | undefined;
}

/** One memory's bar: the stretches fill the track in the ratio of these MiB (what is not the model's, its need, what stays free). */
export interface FitBar {
  /** Which memory the bar is of: the card's VRAM or the PC's RAM. */
  kind: 'vram' | 'ram';
  /** What is not the model's: the reserve of the card, the half of the RAM the model may not take. */
  others: number;
  /** What the model takes of this memory. */
  need: number;
  /** What stays free for the model: «вільно 8,3GB». */
  free: number;
  /** The free room written as the bar says it. */
  freeWord: string;
}

/** A model against the memory, as the fit mark's card draws it. */
export interface FitCard {
  tier: Exclude<FitTier, 'unknown'>;
  /** The tier's one word («Швидко»). */
  verdict: string;
  /** The label over the need («Потрібно»). */
  needLabel: string;
  /** What the files need, «≈ 14,2GB». */
  need: string;
  /** The card's VRAM, then the RAM when the PC's reading says one. */
  bars: readonly FitBar[];
  /** A model that does not fit: what is still missing (MiB, and as written) and the note of the RAM that was counted; none for a model that fits. */
  short?: { mb: number; word: string; note: string };
}

/**
 * The figures of the fit mark's card for a tier and the memory the judgement compared: the VRAM bar's scale is the card's total (the reserve is not the model's, the need takes
 * what the card's budget holds, the rest is free) and the RAM bar's is the PC's RAM (the half the model may spill into is its room; the other half is not the model's). The figures are
 * the ones contracts' `fitTier` used (`VRAM_RESERVE_MB`, `ramSpillMb`), never a live reading. Undefined for `unknown` and when the need or the card's total is not known: the mark keeps its words.
 */
export function fitCard(tier: FitTier, numbers: FitNumbers): FitCard | undefined {
  const { needMb, gpuTotalMb, ramMb } = numbers;
  if (
    tier === 'unknown' ||
    needMb === undefined ||
    needMb < 0 ||
    gpuTotalMb === null ||
    gpuTotalMb <= 0
  ) {
    return undefined;
  }
  const reserve = Math.min(VRAM_RESERVE_MB, gpuTotalMb);
  const budget = gpuTotalMb - reserve;
  const vramNeed = Math.min(needMb, budget);
  const room = ramSpillMb(ramMb);
  const ramNeed = Math.min(needMb - vramNeed, room);
  const short = needMb - vramNeed - ramNeed;
  const bar = (kind: FitBar['kind'], others: number, need: number, free: number): FitBar => ({
    kind,
    others,
    need,
    free,
    freeWord: fit().free(gb(free)),
  });
  return {
    tier,
    verdict: fit().short[tier],
    needLabel: fit().needLabel,
    need: `≈ ${gb(needMb)}`,
    bars: [
      bar('vram', reserve, vramNeed, budget - vramNeed),
      ...(room > 0 && ramMb !== null ? [bar('ram', ramMb - room, ramNeed, room - ramNeed)] : []),
    ],
    ...(tier === 'none' && short > 0
      ? { short: { mb: short, word: fit().lacks(gb(short)), note: fit().lacksNote } }
      : {}),
  };
}
