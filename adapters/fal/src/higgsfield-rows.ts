/** A resolution tier a model takes, and the long side the studio takes it to stand for when it picks the tier nearest to a frame. */
export interface HiggsfieldTier {
  /** The tier's word in the model's schema (`720p`, `1k`). */
  readonly value: string;
  /** The nominal long side of the tier, in pixels: only the pick of a tier reads it, the service draws its own size. */
  readonly long: number;
}

/**
 * One image model of Higgsfield, as data: the studio's id of it, its path (the endpoint of the call and, after `/estimate/`, of its price
 * quote), its name as Higgsfield writes it, the page its fields were read on, the aspect ratios its schema lists, the resolution tiers it
 * has, whether it takes a seed, and the fields every call sets besides the prompt. No row holds a price: Higgsfield quotes each call.
 */
export interface HiggsfieldRow {
  /** The id the studio's model id is made of (`soul-v2`). */
  readonly id: string;
  /** The model's path, without the leading slash: the provider's own id of it. */
  readonly model: string;
  /** The model's name as Higgsfield writes it. */
  readonly name: string;
  /** The model's page in the docs the row was read on (a `.md` address), and the day it was read. */
  readonly source: { readonly page: string; readonly read: string };
  /** The ratios the schema's `aspect_ratio` lists, as `W:H`. */
  readonly ratios: readonly string[];
  /** The tiers the schema's `resolution` lists, smallest first; absent: the model has no such field and draws at its own size. */
  readonly tiers?: readonly HiggsfieldTier[];
  /** The range the schema bounds its seed to; absent: the model takes none. */
  readonly seed?: { readonly min: number; readonly max: number };
  /** The fields every call sets, each one a choice the schema lists. */
  readonly fixed?: Readonly<Record<string, string | number | boolean>>;
}

/** The day every row's page was read. */
const READ = '2026-12-05';

/** The nominal long side of a model with no resolution field: the size its frames are drawn at. */
export const HIGGSFIELD_PLAIN_LONG = 1024;

/** A model's page in Higgsfield's docs (`path` under `/docs/models/`), read on {@link READ}. */
const pageOf = (path: string): HiggsfieldRow['source'] => ({
  page: `https://docs.higgsfield.ai/docs/models/${path}.md`,
  read: READ,
});

/** The ratios SOUL and SOUL V2 list. */
const SOUL_RATIOS = ['9:16', '16:9', '4:3', '3:4', '1:1', '2:3', '3:2'];

/** The tiers SOUL and SOUL V2 list: 720p and 1080p stand for the long sides of those frames. */
const SOUL_TIERS = [
  { value: '720p', long: 1280 },
  { value: '1080p', long: 1920 },
];

/** The ratios Qwen Image 3 and Z-Image Turbo list. */
const QWEN_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '7:9', '9:7', '9:16', '16:9', '21:9'];

/** The seeds Qwen Image 3 and Z-Image Turbo take. */
const QWEN_SEEDS = { min: 0, max: 2147483647 };

/** The seeds SOUL and SOUL V2 take. */
const SOUL_SEEDS = { min: 1, max: 1000000 };

/**
 * The rows of Higgsfield's image models whose page the studio has read: each row's path and fields are the page's own. A model that takes
 * a reference picture for an edit, or whose page was not read, is not here (SOUL Cinema, the Recraft Pro and utility models, Marketing
 * Studio and Ads Studio, Seedream). Optional fields the studio has no control for (the prompt enhancement, the styles) are left to the
 * service's own defaults.
 */
export const HIGGSFIELD_ROWS: readonly HiggsfieldRow[] = [
  {
    id: 'soul',
    model: 'higgsfield-ai/soul/standard',
    name: 'SOUL',
    source: pageOf('soul-standard/generate'),
    ratios: SOUL_RATIOS,
    tiers: SOUL_TIERS,
    seed: SOUL_SEEDS,
    fixed: { batch_size: 1 },
  },
  {
    id: 'soul-v2',
    model: 'higgsfield-ai/soul/v2/standard',
    name: 'SOUL V2',
    source: pageOf('soul-2/generate'),
    ratios: SOUL_RATIOS,
    tiers: SOUL_TIERS,
    seed: SOUL_SEEDS,
    fixed: { batch_size: 1 },
  },
  {
    id: 'qwen-image-3',
    model: 'alibaba/qwen-image-3/text-to-image',
    name: 'Qwen Image 3',
    source: pageOf('qwen-image-3/text-to-image'),
    ratios: QWEN_RATIOS,
    // its page: the 2k tier of a square frame is 1536 by 1536, not 2048
    tiers: [
      { value: '1k', long: 1024 },
      { value: '2k', long: 1536 },
    ],
    seed: QWEN_SEEDS,
  },
  {
    id: 'ideogram-4',
    model: 'ideogram/v4.0',
    name: 'Ideogram 4.0',
    source: pageOf('ideogram-4/generate'),
    ratios: [
      '1:1',
      '1:2',
      '2:1',
      '2:3',
      '3:2',
      '4:5',
      '5:4',
      '9:16',
      '16:9',
      '5:8',
      '8:5',
      '3:4',
      '4:3',
      '9:22',
      '22:9',
      '9:23',
      '23:9',
      '3:8',
      '8:3',
      '5:12',
      '12:5',
      '1:3',
      '3:1',
    ],
  },
  {
    id: 'recraft-v4.1',
    model: 'recraft/v4.1/text-to-image',
    name: 'Recraft V4.1',
    source: pageOf('recraft-v4-1/text-to-image'),
    ratios: [
      '1:1',
      '2:1',
      '1:2',
      '3:2',
      '2:3',
      '4:3',
      '3:4',
      '5:4',
      '4:5',
      '6:10',
      '14:10',
      '10:14',
      '16:9',
      '9:16',
    ],
    tiers: [{ value: '1k', long: 1024 }],
    fixed: { output_format: 'png' },
  },
  {
    id: 'grok-imagine-2',
    model: 'xai/grok-imagine-image-2.0',
    name: 'Grok Imagine 2.0',
    source: pageOf('grok-image-2/generate-and-edit'),
    // its `auto` ratio is left out: the studio always names the frame's own
    ratios: ['1:1', '1:2', '2:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'],
    tiers: [
      { value: '1k', long: 1024 },
      { value: '2k', long: 2048 },
    ],
  },
  {
    id: 'z-image-turbo',
    model: 'z-image/turbo',
    name: 'Z-Image Turbo',
    source: pageOf('z-image-turbo/generate'),
    ratios: QWEN_RATIOS,
    tiers: [
      { value: '1k', long: 1024 },
      { value: '2k', long: 2048 },
    ],
    seed: QWEN_SEEDS,
  },
];
