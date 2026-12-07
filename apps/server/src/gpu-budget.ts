import type { GpuProbe } from '@onart/core';
import type { GpuStatus } from '@onart/contracts';

/** A GPU probe that remembers the last good total. */
export interface TrackedGpu {
  /** The probe to hand out: every reading passes through it, with `gpu` the diffusion card. */
  readonly probe: GpuProbe;
  /** The diffusion card's total memory of the last reading that had one, in MiB; `null` until the first. A later `null` reading never clears it. */
  lastGoodMb: () => number | null;
}

const CUDA_DEVICE = '--cuda-device';

/**
 * The card the engine draws on: the first device of the user's `--cuda-device` (`1` or `1,0`, as a word after the flag or after
 * an `=`), else card 0. The engine makes the first visible device its primary one.
 */
export const diffusionCardOf = (flags: readonly string[] = []): number => {
  for (const [at, word] of flags.entries()) {
    const value = word.startsWith(`${CUDA_DEVICE}=`)
      ? word.slice(CUDA_DEVICE.length + 1)
      : undefined;
    if (value !== undefined || word === CUDA_DEVICE) {
      const first = Number.parseInt(value ?? flags[at + 1] ?? '', 10);
      return first >= 0 ? first : 0;
    }
  }
  return 0;
};

/**
 * The reading with `gpu` made the card at `index` (its figures, its place first in `cards`); the reading as it is when it lists no
 * such card or the card is already the first. The compute load and the foreign processes are the reading's own, not per card, so the
 * load is dropped for another card.
 */
const onDiffusionCard = (reading: GpuStatus, index: number): GpuStatus => {
  const card = reading.cards?.find((one) => one.index === index);
  if (card === undefined || reading.cards?.[0] === card) {
    return reading;
  }
  const others = (reading.cards ?? []).filter((one) => one !== card);
  return {
    ...reading,
    name: card.name,
    totalMb: card.totalMb,
    freeMb: card.freeMb,
    utilizationPct: null,
    cards: [card, ...others],
  };
};

/**
 * Wraps the GPU probe so the studio keeps one figure to judge model sizes with: the variant a model loads when the user chose none
 * (`chosenVariants`) and the marks of the catalog must not flip because one nvidia-smi call failed. The reading is the diffusion
 * card's (`diffusionCard`, card 0 unless the engine runs on another), never a sum of cards; the rest pass through unchanged.
 */
export const trackGpu = (inner: GpuProbe, diffusionCard: () => number = () => 0): TrackedGpu => {
  let lastGood: number | null = null;
  return {
    probe: {
      read: async () => {
        const read = await inner.read();
        const reading = read === null ? null : onDiffusionCard(read, diffusionCard());
        if (reading !== null && reading.totalMb > 0) {
          lastGood = reading.totalMb;
        }
        return reading;
      },
    },
    lastGoodMb: () => lastGood,
  };
};
