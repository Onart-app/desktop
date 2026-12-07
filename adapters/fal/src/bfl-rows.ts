import { MEGAPIXEL } from '@onart/contracts';

import type { ProviderPrice } from '@onart/contracts';

/**
 * How an endpoint takes the size of a picture: a `width` and a `height` (`dimensions`), or an `aspect_ratio` alone (`ratio`: the model
 * draws its own size). The sides a frame may have and their grid are the studio's own.
 */
export interface BflSize {
  readonly kind: 'dimensions' | 'ratio';
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/**
 * One model of Black Forest Labs, as data: its endpoint (`/v1/<model>`), how it takes a size, the pictures it edits with and how it names
 * them, whether it takes a mask, a seed and a `png` output, whether it has the fast/quality choice, and the price its table publishes.
 */
export interface BflRow {
  /** The endpoint's name (`flux-2-pro`): the request goes to `/v1/<model>`. */
  readonly model: string;
  /** The model's name as Black Forest Labs writes it. */
  readonly name: string;
  readonly size: BflSize;
  /** The most reference pictures the model edits with; absent: it draws from a text alone. */
  readonly edit?: number;
  /** How the references ride in the request: `images` (a list) or the numbered `input_image` fields; `images` when absent. */
  readonly referenceField?: 'images' | 'input_image';
  /** Whether the model repaints the area a mask names. */
  readonly mask?: boolean;
  /** Whether the model takes a seed. */
  readonly seed?: boolean;
  /** Whether the model takes `output_format` (and is asked for a PNG). */
  readonly png?: boolean;
  /** Whether the model has the `mode` choice, `fast` or `quality`. */
  readonly mode?: boolean;
  /** What Black Forest Labs publishes for a call; absent where it publishes none the studio has read. */
  readonly price?: ProviderPrice;
}

const PRICES = 'https://bfl.ai/pricing';
const READ = '2026-12-04';

/** The most pixels each size tier of a price table covers: a frame is priced by the next tier up that holds its pixels. */
const TIER = {
  square768: 768 * 768,
  mp1: MEGAPIXEL,
  mp2_25: 2.25 * MEGAPIXEL,
  mp4: 4 * MEGAPIXEL,
} as const;

/** A price per picture by the tier its pixels fall in (the cheapest tier is the amount a menu shows as «from»). */
const perImageByTier = (tiers: readonly (readonly [number, number])[]): ProviderPrice => ({
  amount: Math.min(...tiers.map(([, amount]) => amount)),
  unit: 'image',
  currency: 'USD',
  sizes: tiers.map(([pixels, amount]) => ({ pixels, amount })),
  read: READ,
  source: PRICES,
});

/**
 * A price by tier for a model whose `mode` knob has fast and quality rates: the fast tiers are the price (the knob's default, whose
 * least tier a menu shows as «from»), the quality tiers ride as its other option.
 */
const perImageByMode = (
  fast: readonly (readonly [number, number])[],
  quality: readonly (readonly [number, number])[],
): ProviderPrice => {
  const { amount, sizes } = perImageByTier(quality);
  return {
    ...perImageByTier(fast),
    by: { knob: 'mode', options: { quality: { amount, sizes: sizes ?? [] } } },
  };
};

/**
 * A price per started megapixel where the first is dearer than each further one: the further rate is the unit and the difference rides
 * as the call's own charge, so a frame of n megapixels costs `first + (n - 1) × further`.
 */
const perMegapixel = (first: number, further: number): ProviderPrice => ({
  amount: further,
  unit: 'megapixel',
  currency: 'USD',
  ...(first > further ? { surcharge: Math.round((first - further) * 1e6) / 1e6 } : {}),
  read: READ,
  source: PRICES,
});

/** The sides FLUX 3.x draws: up to 4 megapixels, the most a frame with references may have. */
const FLUX_3_SIZE: BflSize = { kind: 'dimensions', min: 256, max: 2048, step: 16 };
/** FLUX 3.1 needs at least 250 000 pixels and a ratio within 8:1, which 512 on the short side and 2048 on the long keep. */
const FLUX_31_SIZE: BflSize = { kind: 'dimensions', min: 512, max: 2048, step: 16 };
/** FLUX.2 takes 64 and up with no stated bound above; the studio draws up to 4 megapixels. */
const FLUX_2_SIZE: BflSize = { kind: 'dimensions', min: 256, max: 2048, step: 16 };
/** Kontext takes a ratio between 21:9 and 9:21 and draws its own size. */
const KONTEXT_SIZE: BflSize = { kind: 'ratio', min: 256, max: 2048, step: 16 };

/**
 * The rows of Black Forest Labs' models. A FLUX 3.1 frame is priced at the rates of its `mode` (fast by default), the base rates and
 * never a promotion. The Kontext rows have no price: neither the pricing page nor its docs state one for them, so a limit refuses them. FLUX.2 takes no reference picture here: its schema names only «a path to the input image».
 */
export const BFL_ROWS: readonly BflRow[] = [
  {
    model: 'flux-3.1-image',
    name: 'FLUX 3.1 Image',
    size: FLUX_31_SIZE,
    edit: 10,
    mask: true,
    png: true,
    mode: true,
    price: perImageByMode(
      [
        [TIER.mp1, 0.015],
        [TIER.mp2_25, 0.024],
        [TIER.mp4, 0.04],
      ],
      [
        [TIER.mp1, 0.03],
        [TIER.mp2_25, 0.042],
        [TIER.mp4, 0.06],
      ],
    ),
  },
  {
    model: 'flux-3-image',
    name: 'FLUX 3 Image',
    size: FLUX_3_SIZE,
    edit: 10,
    price: perImageByTier([
      [TIER.square768, 0.041],
      [TIER.mp1, 0.048],
      [TIER.mp2_25, 0.07],
      [TIER.mp4, 0.1],
    ]),
  },
  {
    model: 'flux-3-image-klein',
    name: 'FLUX 3 Image Klein',
    size: FLUX_3_SIZE,
    edit: 10,
    seed: true,
    png: true,
    price: perImageByTier([
      [TIER.square768, 0.008],
      [TIER.mp1, 0.009],
      [TIER.mp2_25, 0.011],
      [TIER.mp4, 0.014],
    ]),
  },
  {
    model: 'flux-kontext-pro',
    name: 'FLUX Kontext [pro]',
    size: KONTEXT_SIZE,
    edit: 4,
    referenceField: 'input_image',
    seed: true,
    png: true,
  },
  {
    model: 'flux-kontext-max',
    name: 'FLUX Kontext [max]',
    size: KONTEXT_SIZE,
    edit: 4,
    referenceField: 'input_image',
    seed: true,
    png: true,
  },
  {
    model: 'flux-2-pro',
    name: 'FLUX.2 [pro]',
    size: FLUX_2_SIZE,
    seed: true,
    png: true,
    price: perMegapixel(0.03, 0.015),
  },
  {
    model: 'flux-2-max',
    name: 'FLUX.2 [max]',
    size: FLUX_2_SIZE,
    seed: true,
    png: true,
    price: perMegapixel(0.07, 0.03),
  },
  {
    model: 'flux-2-flex',
    name: 'FLUX.2 [flex]',
    size: FLUX_2_SIZE,
    seed: true,
    png: true,
    price: perMegapixel(0.05, 0.05),
  },
  {
    model: 'flux-2-klein-4b',
    name: 'FLUX.2 [klein] 4B',
    size: FLUX_2_SIZE,
    seed: true,
    png: true,
    price: perMegapixel(0.014, 0.001),
  },
  {
    model: 'flux-2-klein-9b',
    name: 'FLUX.2 [klein] 9B',
    size: FLUX_2_SIZE,
    seed: true,
    png: true,
    price: perMegapixel(0.015, 0.002),
  },
];
