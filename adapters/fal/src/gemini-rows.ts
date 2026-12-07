import type { ProviderPrice } from '@onart/contracts';

/** The size tiers Google's `imageSize` takes, with the long side of the frame each one draws. */
export const GEMINI_TIERS = { '512': 512, '1K': 1024, '2K': 2048, '4K': 4096 } as const;
/** A size tier of Google's `imageSize`. */
export type GeminiTier = keyof typeof GEMINI_TIERS;

/**
 * One model of Google Gemini, as data: its id (`POST /v1beta/models/<model>:generateContent`), the references it draws with, the size
 * tiers it takes from the smallest up, each with the price Google publishes per picture (none where it published none), and a note.
 */
export interface GeminiRow {
  readonly model: string;
  /** The model's name as Google writes it. */
  readonly name: string;
  /** The most reference pictures the model takes. */
  readonly edit: number;
  /** The tiers the model draws at, smallest first, each with its price in dollars where Google publishes one. */
  readonly tiers: readonly (readonly [GeminiTier, number | undefined])[];
  /** What a person should know of the model besides its price (its licence note carries it). */
  readonly note?: string;
}

const PRICES = 'https://aistudio.google.com/docs/pricing';
const READ = '2026-12-04';

/** The price of a row: each tier's amount for the frames up to its long side, the least as the amount a menu shows as «from»; none while a tier has no price. */
export const priceOfTiers = (tiers: GeminiRow['tiers']): ProviderPrice | undefined => {
  const sizes = tiers.flatMap(([tier, amount]) =>
    amount === undefined ? [] : [{ upTo: GEMINI_TIERS[tier], amount }],
  );
  if (sizes.length === 0 || sizes.length < tiers.length) {
    return undefined;
  }
  return {
    amount: Math.min(...sizes.map(({ amount }) => amount)),
    unit: 'image',
    currency: 'USD',
    sizes,
    read: READ,
    source: PRICES,
  };
};

/**
 * The rows of Google's image models (Nano Banana). A model whose price Google published for none of its tiers has none, so a limit
 * refuses it; every one draws from a text alone or with references, and none takes a mask.
 */
export const GEMINI_ROWS: readonly GeminiRow[] = [
  {
    model: 'gemini-nano-banana-2.1',
    name: 'Nano Banana 2.1',
    edit: 14,
    tiers: [
      ['1K', 0.0336],
      ['2K', 0.0504],
      ['4K', 0.113],
    ],
  },
  {
    model: 'gemini-3.1-flash-image',
    name: 'Nano Banana 2',
    edit: 14,
    tiers: [
      ['512', 0.045],
      ['1K', 0.067],
      ['2K', 0.101],
      ['4K', 0.151],
    ],
  },
  {
    model: 'gemini-3-pro-image',
    name: 'Nano Banana Pro',
    edit: 14,
    tiers: [
      ['1K', 0.134],
      ['2K', 0.134],
      ['4K', 0.24],
    ],
  },
  {
    model: 'gemini-3.1-flash-lite-image',
    name: 'Gemini 3.1 Flash Lite Image',
    edit: 14,
    tiers: [['1K', undefined]],
  },
  {
    model: 'gemini-2.5-flash-image',
    name: 'Nano Banana',
    edit: 3,
    tiers: [['1K', 0.039]],
    note: 'Google ends this model on 15 March 2027.',
  },
];
