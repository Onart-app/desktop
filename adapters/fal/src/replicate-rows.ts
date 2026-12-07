import type { ProviderPrice } from '@onart/contracts';

/**
 * How a model takes the size of a picture, as its public schema says: a `width` and a `height` between `min` and `max` (`dimensions`),
 * an `aspect_ratio` from a list and a size of its own (`ratio`), or a `size` from a list of `WxH` (`list`).
 */
export type ReplicateSize =
  | {
      readonly kind: 'dimensions';
      readonly min: number;
      readonly max: number;
      readonly step: number;
    }
  | { readonly kind: 'ratio'; readonly ratios: readonly string[] }
  | { readonly kind: 'list'; readonly values: readonly string[] };

/**
 * One official model of Replicate, as data: the studio's id of it, its `<owner>/<name>`, its name as Replicate writes it, how it takes a
 * size, the fields every call sets besides the prompt (what the schema's choices give: a PNG output, the `custom` size), whether it takes
 * a seed, and the price its page states per output image. A model with no price is not a row.
 */
export interface ReplicateRow {
  /** The id the studio's model id is made of (`flux-schnell`). */
  readonly id: string;
  /** The model's `<owner>/<name>`: the provider's own id of it, the endpoint of the call. */
  readonly model: string;
  /** The model's name as Replicate writes it. */
  readonly name: string;
  readonly size: ReplicateSize;
  /** The fields every call sets (`output_format`), each one a choice the model's schema lists. */
  readonly fixed?: Readonly<Record<string, string | number | boolean>>;
  /** Whether the model takes a seed. */
  readonly seed?: boolean;
  /** The range the model's schema bounds its seed to (absent: any whole number); a seed outside it is folded into it. */
  readonly seedRange?: { readonly min: number; readonly max: number };
  /** What the model's page states for a picture. */
  readonly price: ProviderPrice;
}

/** The day every row's schema (`https://replicate.com/<owner>/<name>/api/schema`) and price were read. */
const READ = '2026-12-05';

/** The price a model's page states for one output image, in dollars. */
const perImage = (model: string, amount: number): ProviderPrice => ({
  amount,
  unit: 'image',
  currency: 'USD',
  read: READ,
  source: `https://replicate.com/${model}`,
});

/** The ratios FLUX.1 [dev] and [schnell] list. */
const FLUX_RATIOS = [
  '1:1',
  '16:9',
  '21:9',
  '3:2',
  '2:3',
  '4:5',
  '5:4',
  '3:4',
  '4:3',
  '9:16',
  '9:21',
];

/** The ratios Ideogram v3 lists. */
const IDEOGRAM_RATIOS = [
  '1:3',
  '3:1',
  '1:2',
  '2:1',
  '9:16',
  '16:9',
  '10:16',
  '16:10',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '1:1',
];

/** The seeds Ideogram v3's schema takes: its `seed` has a maximum and no minimum, so zero up. */
const IDEOGRAM_SEEDS = { min: 0, max: 2147483647 };

/** The sizes Recraft V3 lists. */
const RECRAFT_V3_SIZES = [
  '1024x1024',
  '1365x1024',
  '1024x1365',
  '1536x1024',
  '1024x1536',
  '1820x1024',
  '1024x1820',
  '1024x2048',
  '2048x1024',
  '1434x1024',
  '1024x1434',
  '1024x1280',
  '1280x1024',
  '1024x1707',
  '1707x1024',
];

/** The sizes Recraft V4 Pro lists. */
const RECRAFT_V4_SIZES = [
  '2048x2048',
  '3072x1536',
  '1536x3072',
  '2560x1664',
  '1664x2560',
  '2432x1792',
  '1792x2432',
  '2304x1792',
  '1792x2304',
  '1664x2688',
  '2560x1792',
  '1792x2560',
  '2688x1536',
  '1536x2688',
];

/**
 * The rows of Replicate's official image models whose public schema the studio has read and whose page states a price per output image
 * (FLUX.2 [pro] is billed by the megapixel and its rate is unverified, and the models that need a reference picture are not here). The
 * seed and the PNG output are asked where the schema has them; a model that draws its own size is asked the ratio nearest to the frame.
 */
export const REPLICATE_ROWS: readonly ReplicateRow[] = [
  {
    id: 'flux-1.1-pro',
    model: 'black-forest-labs/flux-1.1-pro',
    name: 'FLUX 1.1 [pro]',
    size: { kind: 'dimensions', min: 256, max: 1440, step: 32 },
    fixed: { aspect_ratio: 'custom', output_format: 'png' },
    seed: true,
    price: perImage('black-forest-labs/flux-1.1-pro', 0.04),
  },
  {
    id: 'flux-dev',
    model: 'black-forest-labs/flux-dev',
    name: 'FLUX.1 [dev]',
    size: { kind: 'ratio', ratios: FLUX_RATIOS },
    fixed: { megapixels: '1', output_format: 'png' },
    seed: true,
    price: perImage('black-forest-labs/flux-dev', 0.025),
  },
  {
    id: 'flux-schnell',
    model: 'black-forest-labs/flux-schnell',
    name: 'FLUX.1 [schnell]',
    size: { kind: 'ratio', ratios: FLUX_RATIOS },
    fixed: { megapixels: '1', output_format: 'png' },
    seed: true,
    price: perImage('black-forest-labs/flux-schnell', 0.003),
  },
  {
    id: 'ideogram-v3-quality',
    model: 'ideogram-ai/ideogram-v3-quality',
    name: 'Ideogram v3 Quality',
    size: { kind: 'ratio', ratios: IDEOGRAM_RATIOS },
    seed: true,
    seedRange: IDEOGRAM_SEEDS,
    price: perImage('ideogram-ai/ideogram-v3-quality', 0.09),
  },
  {
    id: 'ideogram-v3-turbo',
    model: 'ideogram-ai/ideogram-v3-turbo',
    name: 'Ideogram v3 Turbo',
    size: { kind: 'ratio', ratios: IDEOGRAM_RATIOS },
    seed: true,
    seedRange: IDEOGRAM_SEEDS,
    price: perImage('ideogram-ai/ideogram-v3-turbo', 0.03),
  },
  {
    id: 'recraft-v3',
    model: 'recraft-ai/recraft-v3',
    name: 'Recraft V3',
    size: { kind: 'list', values: RECRAFT_V3_SIZES },
    price: perImage('recraft-ai/recraft-v3', 0.04),
  },
  {
    id: 'recraft-v4-pro',
    model: 'recraft-ai/recraft-v4-pro',
    name: 'Recraft V4 Pro',
    size: { kind: 'list', values: RECRAFT_V4_SIZES },
    price: perImage('recraft-ai/recraft-v4-pro', 0.25),
  },
  {
    id: 'seedream-4.5',
    model: 'bytedance/seedream-4.5',
    name: 'Seedream 4.5',
    size: { kind: 'dimensions', min: 1024, max: 4096, step: 1 },
    fixed: { size: 'custom' },
    price: perImage('bytedance/seedream-4.5', 0.04),
  },
  {
    id: 'seedream-5-lite',
    model: 'bytedance/seedream-5-lite',
    name: 'Seedream 5 Lite',
    size: { kind: 'ratio', ratios: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9'] },
    fixed: { size: '2K', output_format: 'png' },
    price: perImage('bytedance/seedream-5-lite', 0.035),
  },
  {
    id: 'qwen-image',
    model: 'qwen/qwen-image',
    name: 'Qwen-Image',
    size: { kind: 'ratio', ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] },
    fixed: { output_format: 'png' },
    seed: true,
    price: perImage('qwen/qwen-image', 0.025),
  },
];
