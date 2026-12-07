import type { ProviderPrice } from '@onart/contracts';

/**
 * One model of Ideogram, as data: the studio's id of it (`v4-6`), its endpoint (the path after `/v2/image/`: the call goes to
 * `/v2/image/<model>`), its name as Ideogram writes it, whether it edits a picture (`precise-edit`) or draws from a text, and the
 * price its table publishes.
 */
export interface IdeogramRow {
  /** The id the studio's model id is made of (`ideogram-v4-6`). */
  readonly id: string;
  /** The endpoint's path under `/v2/image/` (`generate/ideogram-4-6`): the provider's own id of the model. */
  readonly model: string;
  /** The model's name as Ideogram writes it. */
  readonly name: string;
  /** Whether the endpoint edits a picture it is sent (with a mask and references); false: it draws from a text. */
  readonly edits: boolean;
  /** What Ideogram publishes for a call; absent where it publishes none the studio has read. */
  readonly price?: ProviderPrice;
}

const PRICES = 'https://ideogram.ai/features/api-pricing';
const READ = '2026-12-04';

/** The most pixels each size tier of the price table covers: Ideogram bills a frame above 2048 × 2048 at its 4K rate. */
const TIER = { twoK: 2048 * 2048, fourK: 4096 * 4096 } as const;

/** The quality levels of the studio's `quality` choice, in the order they are offered, and the word the service takes for each. */
export const IDEOGRAM_QUALITIES = {
  'very low': 'very_low',
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const;
/** The level a frame is drawn at when none is picked (the service's own default). */
export const IDEOGRAM_DEFAULT_QUALITY = 'medium';

/** The tiers of one level: its rate up to 2048 × 2048 and, where the table states one, its rate above. */
const tiersOf = (twoK: number, fourK?: number) => [
  { pixels: TIER.twoK, amount: twoK },
  ...(fourK === undefined ? [] : [{ pixels: TIER.fourK, amount: fourK }]),
];

/**
 * The price of a call that draws from a text, by the quality picked: the medium rates are the price (the choice's default, whose least
 * tier a menu shows as «from»), the other levels ride as the choice's other options. `very low` renders up to 2K, so it has no 4K tier.
 */
const generatePrice: ProviderPrice = {
  amount: 0.06,
  unit: 'image',
  currency: 'USD',
  sizes: tiersOf(0.06, 0.12),
  by: {
    knob: 'quality',
    options: {
      'very low': { amount: 0.008, sizes: tiersOf(0.008) },
      low: { amount: 0.03, sizes: tiersOf(0.03, 0.06) },
      high: { amount: 0.1, sizes: tiersOf(0.1, 0.2) },
    },
  },
  read: READ,
  source: PRICES,
};

/** The price of a precise edit, which the studio always asks at the high level (Ideogram states its edit rates for that one). */
const editPrice: ProviderPrice = {
  amount: 0.22,
  unit: 'image',
  currency: 'USD',
  sizes: tiersOf(0.22, 0.6),
  read: READ,
  source: PRICES,
};

/** The rows of Ideogram's models: Ideogram 4.6 drawn from a text, and its precise edit with references and a mask. */
export const IDEOGRAM_ROWS: readonly IdeogramRow[] = [
  {
    id: 'v4-6',
    model: 'generate/ideogram-4-6',
    name: 'Ideogram 4.6',
    edits: false,
    price: generatePrice,
  },
  {
    id: 'v4-6-edit',
    model: 'precise-edit/ideogram-4-6',
    name: 'Ideogram 4.6 Edit',
    edits: true,
    price: editPrice,
  },
];
