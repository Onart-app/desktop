import { z } from 'zod';

import { ProviderPriceSchema } from './remote-price.ts';

/**
 * One image model of a provider whose catalog the studio reads from the provider's API, as the studio keeps it: the provider's id, the
 * controls the model's own parameter list offers and the price a call bills at. Only a model a request can fill and whose price can be
 * estimated before the call is kept; its adapter is made of this, so a new model of the provider needs no row of ours.
 */
export const RemoteCatalogModelSchema = z.object({
  /** The provider's own id of the model (`black-forest-labs/flux.2-pro`): the manifest's `remote.endpoint`. */
  id: z.string().min(1).max(200),
  /** The model's name as the provider shows it. */
  name: z.string().min(1).max(200),
  /** The aspect ratios (`16:9`) the model takes; absent: the model takes none, so the request's shape is not sent. */
  aspects: z.array(z.string().min(1).max(20)).min(1).optional(),
  /** The request field the size goes in, and the values it takes (a tier such as `1K` or `2048x2048`); absent: the size is not sent. */
  size: z
    .object({
      field: z.enum(['resolution', 'size']),
      values: z.array(z.string().min(1).max(20)).min(1),
    })
    .optional(),
  /**
   * How many reference pictures a request may send (`min` of 1 or more: the model needs a picture, so it is offered for an edit only);
   * absent: the model takes none.
   */
  references: z.object({ min: z.int().nonnegative(), max: z.int().positive() }).optional(),
  /** Whether the model takes a seed. */
  seed: z.boolean(),
  /** What a call of the model bills: per picture or per megapixel. */
  price: ProviderPriceSchema,
});
/** One image model of a provider's own catalog. */
export type RemoteCatalogModel = z.infer<typeof RemoteCatalogModelSchema>;

/** A size a provider names, in pixels: a tier (`512`, `1K`, `1.5K`) is its long side, `2048x1024` both sides. */
export interface RemoteSizeValue {
  readonly long: number;
  readonly short?: number;
}

/** What a tier of the provider's own size names (`1K` is 1024 pixels, as the providers count). */
const TIER = /^(\d+(?:\.\d+)?)(k?)$/i;
const PIXELS = /^(\d+)x(\d+)$/i;

/** The pixels a size value of a provider's list names; undefined for a word the studio cannot place (`auto`). */
export const remoteSizeValue = (value: string): RemoteSizeValue | undefined => {
  const pixels = PIXELS.exec(value);
  if (pixels?.[1] !== undefined && pixels[2] !== undefined) {
    const sides = [Number(pixels[1]), Number(pixels[2])];
    return { long: Math.max(...sides), short: Math.min(...sides) };
  }
  const tier = TIER.exec(value);
  if (tier?.[1] === undefined) {
    return undefined;
  }
  const long = Math.round(Number(tier[1]) * (tier[2] === '' ? 1 : 1024));
  return long > 0 ? { long } : undefined;
};
