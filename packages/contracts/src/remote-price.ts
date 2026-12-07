import { z } from 'zod';

import { FrameIdSchema, JobIdSchema, LlmTaskIdSchema, TimestampSchema } from './ids.ts';

/** The one currency the studio counts in: the limit is set in it and a price in another is read as unknown. */
export const SPEND_CURRENCY = 'USD';

/** What a provider bills a call by: a picture, or each started million pixels of it. */
export const PRICE_UNITS = ['image', 'megapixel'] as const;

/**
 * What one picture costs at a size a price is quoted for: a size exactly (`width` and `height`), or a tier of resolution (`upTo`, the
 * longest side the tier covers: a frame whose long side is above the previous tier's `upTo` and not above this one's is in the tier),
 * or a tier of area (`pixels`, the most pixels the tier covers, by the same rule: for a service that bills by the area of a frame).
 */
export const PricedSizeSchema = z.union([
  z.object({
    width: z.int().positive(),
    height: z.int().positive(),
    amount: z.number().nonnegative(),
  }),
  z.object({ upTo: z.int().positive(), amount: z.number().nonnegative() }),
  z.object({ pixels: z.int().positive(), amount: z.number().nonnegative() }),
]);
/** What one picture costs at a size a price is quoted for. */
export type PricedSize = z.infer<typeof PricedSizeSchema>;

/**
 * What a provider charges for a call of one model, with the unit it bills in (held with the price, never assumed). Read from the
 * provider once its key is stored, or written in a model's row where the provider publishes it; absent where the provider did not say.
 * A price quoted by size holds `sizes`: it applies to those sizes only (a frame of another size has no known price) and `amount` is
 * the least of them, which a row of a menu shows as «from». `read` is the day the price was read and `source` the page it was read on.
 * `surcharge` is what each frame costs besides its picture (a per-request charge), `reference` what each reference picture a frame sends costs.
 * `by` is a price that depends on a knob (a `mode` of fast or quality): `amount` and `sizes` are the knob's default value's, and
 * `by.options` holds the other values, each with its own amount and sizes; a frame whose knob holds one of them is priced by it.
 */
export const ProviderPriceSchema = z.object({
  amount: z.number().nonnegative(),
  unit: z.enum(PRICE_UNITS),
  currency: z.literal(SPEND_CURRENCY),
  sizes: z.array(PricedSizeSchema).min(1).optional(),
  by: z
    .object({
      knob: z.string().min(1),
      options: z.record(
        z.string(),
        z.object({ amount: z.number().nonnegative(), sizes: z.array(PricedSizeSchema).min(1) }),
      ),
    })
    .optional(),
  surcharge: z.number().positive().optional(),
  reference: z.number().positive().optional(),
  read: z.iso.date().optional(),
  source: z.url().optional(),
});
/** What a provider charges for a call of one model. */
export type ProviderPrice = z.infer<typeof ProviderPriceSchema>;

/** The digits money is kept to: a sum of prices never drifts into 0.30000000000000004. */
const MONEY_DIGITS = 1_000_000;

/** `amount` rounded to millionths of the currency. */
export const roundMoney = (amount: number): number =>
  Math.round(amount * MONEY_DIGITS) / MONEY_DIGITS;

/** The pixels of a megapixel as a provider bills it: a 1024 × 1024 frame is one unit, a 2048 × 2048 frame four. */
export const MEGAPIXEL = 1024 * 1024;

/** The units of a price a frame of this size takes: one for a picture, each started megapixel for the other. */
export const priceUnits = (
  price: Pick<ProviderPrice, 'unit'>,
  size: { readonly width: number; readonly height: number },
): number => (price.unit === 'image' ? 1 : Math.ceil((size.width * size.height) / MEGAPIXEL));

/**
 * The frame a price is judged for: its size (and the box it is drawn in when its size is off the grid), and the reference pictures it
 * sends (each costs `reference` where the price has one).
 */
export interface PricedFrame {
  readonly width: number;
  readonly height: number;
  readonly draw?: { readonly width: number; readonly height: number } | undefined;
  readonly refs?: readonly unknown[];
  /** The knob values the frame is drawn with: a price that depends on a knob (`ProviderPrice.by`) is read at the one named here. */
  readonly params?: Readonly<Record<string, unknown>> | undefined;
}

/** The price a frame is billed by: the price itself, or the one of the knob's option the frame holds (`ProviderPrice.by`). */
export const priceFor = (
  price: ProviderPrice,
  frame: Pick<PricedFrame, 'params'>,
): ProviderPrice => {
  const { by, ...base } = price;
  const picked = by === undefined ? undefined : frame.params?.[by.knob];
  const option = typeof picked === 'string' ? by?.options[picked] : undefined;
  return option === undefined ? price : { ...base, amount: option.amount, sizes: option.sizes };
};

/** The sides of a size written `WxH`. */
export const sidesOf = (value: string): { width: number; height: number } => {
  const [width, height] = value.split('x').map(Number);
  return { width: width ?? 0, height: height ?? 0 };
};

/** The sizes `WxH` a service takes, as a manifest and a model's row write them. */
export const SizeListSchema = z.array(z.string().regex(/^[1-9]\d*x[1-9]\d*$/)).min(1);

/** The listed size (`WxH`) nearest to the frame: the shape first, then the area; the first on a tie. */
export const nearestListedSize = (
  values: readonly string[],
  frame: { readonly width: number; readonly height: number },
): string =>
  values.reduce<{ value: string; far: number } | undefined>((best, value) => {
    const size = sidesOf(value);
    const far =
      Math.abs(Math.log(size.width / size.height / (frame.width / frame.height))) * 10 +
      Math.abs(Math.log((size.width * size.height) / (frame.width * frame.height)));
    return best === undefined || far < best.far ? { value, far } : best;
  }, undefined)?.value ?? '';

/**
 * The frame as the service draws it: a service that takes a list of sizes draws the listed one nearest to the frame (its box when the
 * frame is off the grid), so a price is looked up by that size, never by the size asked. With no list the service draws the box the
 * adapter sends (the frame's own size on the grid), and the price follows it.
 */
export const drawnFrame = (
  sizes: readonly string[] | undefined,
  frame: PricedFrame,
): PricedFrame => {
  const box = frame.draw ?? frame;
  const { width, height } = sizes === undefined ? box : sidesOf(nearestListedSize(sizes, box));
  return {
    width,
    height,
    ...(frame.refs === undefined ? {} : { refs: frame.refs }),
    ...(frame.params === undefined ? {} : { params: frame.params }),
  };
};

/**
 * What one unit costs for a frame of this size: the price's amount, or for a price quoted by size the amount of the size it names
 * exactly, else of the smallest tier that covers the frame's long side; undefined for a size the quote does not name (a price is never
 * carried over to a size it was not quoted at).
 */
export const unitPriceAt = (
  price: ProviderPrice,
  size: { readonly width: number; readonly height: number },
): number | undefined => {
  if (price.sizes === undefined) {
    return price.amount;
  }
  const exact = price.sizes.find(
    (one) => 'width' in one && one.width === size.width && one.height === size.height,
  );
  if (exact !== undefined) {
    return exact.amount;
  }
  const long = Math.max(size.width, size.height);
  const area = size.width * size.height;
  return price.sizes
    .flatMap((one) => {
      if ('upTo' in one) {
        return one.upTo >= long ? [{ reach: one.upTo, amount: one.amount }] : [];
      }
      return 'pixels' in one && one.pixels >= area
        ? [{ reach: one.pixels, amount: one.amount }]
        : [];
    })
    .sort((a, b) => a.reach - b.reach)[0]?.amount;
};

/**
 * What one frame is estimated to cost: the price times its units, the surcharge once, and the reference price for each reference it
 * sends; undefined where the price is not known for the size, and for a frame that sends references to a price with no `reference`
 * amount (the service bills its input pictures and the table does not say how much, so the frame has no known price).
 */
export const frameEstimate = (quoted: ProviderPrice, frame: PricedFrame): number | undefined => {
  const price = priceFor(quoted, frame);
  const unit = unitPriceAt(price, frame);
  const refs = frame.refs?.length ?? 0;
  return unit === undefined || (refs > 0 && price.reference === undefined)
    ? undefined
    : roundMoney(
        unit * priceUnits(price, frame) +
          (price.surcharge ?? 0) +
          (price.reference ?? 0) * (frame.refs?.length ?? 0),
      );
};

/**
 * The calendar month of `at` in the PC's time, as the instants it spans: `from` is its first moment, `to` the first moment of the
 * next month (both ISO, so a stored entry is in the month when `from <= at < to`).
 */
export const monthOf = (at: Date): { readonly from: string; readonly to: string } => ({
  from: new Date(at.getFullYear(), at.getMonth(), 1).toISOString(),
  to: new Date(at.getFullYear(), at.getMonth() + 1, 1).toISOString(),
});

/**
 * How a paid call ended: `charged` when its frame arrived; `maybe` when it ended any other way after the provider accepted it
 * (interrupted, timed out, cancelled, failed), since the provider may have charged it.
 */
export const SPEND_STATES = ['charged', 'maybe'] as const;

/**
 * What a paid call was for, each kind with a limit of its own: a frame of a cloud image model (`image`) or a call of the assistant on a
 * priced language-model server (`assistant`).
 */
export const SPEND_KINDS = ['image', 'assistant'] as const;
/** What a paid call was for. */
export type SpendKind = (typeof SPEND_KINDS)[number];

/**
 * One paid call in the spend record: the cost the provider settled for the call when it answers one, else the studio's own estimate of
 * it (the price times its units at the time). Written once the provider accepted the call; never changed or deleted. A call with no known price is recorded
 * with no units and an amount of 0. `jobId` is the job of an image, the task of an assistant's call; an entry with no `kind` is an image's.
 */
export const SpendEntrySchema = z.object({
  id: z.string().min(1),
  at: TimestampSchema,
  provider: z.string().min(1),
  /** The model's id, as a plain string: `manifest.ts` imports this file's neighbour, so the id's schema cannot be imported back. */
  model: z.string().min(1),
  endpoint: z.string().min(1),
  requestId: z.string().min(1),
  jobId: z.union([JobIdSchema, LlmTaskIdSchema]),
  kind: z.enum(SPEND_KINDS).optional(),
  frameId: FrameIdSchema.optional(),
  /** The units the price was multiplied by; absent for a call a restart cut off, whose price is gone. */
  units: z.number().positive().optional(),
  unitPrice: z.number().nonnegative().optional(),
  currency: z.literal(SPEND_CURRENCY),
  amount: z.number().nonnegative(),
  state: z.enum(SPEND_STATES),
});
/** One paid call in the spend record. */
export type SpendEntry = z.infer<typeof SpendEntrySchema>;

/** What `cloud.spend` answers: this month's paid calls, newest first, and their sum. */
export const CloudSpendSchema = z.object({
  from: TimestampSchema,
  to: TimestampSchema,
  currency: z.literal(SPEND_CURRENCY),
  spent: z.number().nonnegative(),
  limit: z.number().positive().optional(),
  entries: z.array(SpendEntrySchema),
});
/** This month's paid calls and their sum. */
export type CloudSpend = z.infer<typeof CloudSpendSchema>;

/**
 * The states of credit and limits every surface words from one table: no key stored, the provider switched off, no known price while a
 * limit is set, the monthly limit reached, the provider's own credit out, the provider not accepting the key. `creditStateOf` reads
 * a refusal or a failure into one; the words are the interface's.
 */
export const CREDIT_STATES = [
  'no-key',
  'off',
  'price-unknown',
  'limit-reached',
  'balance',
  'auth',
] as const;
/** One state of credit and limits. */
export type CreditState = (typeof CREDIT_STATES)[number];

/**
 * The refusals and failures that stand for a credit state, by error code and typed `details.reason`: the one table the surfaces read a
 * toast, a queue row or a tooltip from. `off` has none (a provider switched off leaves the model list; the settings know it).
 */
export const CREDIT_REFUSALS = [
  { code: 'ENGINE_UNAVAILABLE', reason: 'provider-key-missing', state: 'no-key' },
  { code: 'CONFLICT', reason: 'spend-limit', state: 'limit-reached' },
  { code: 'CONFLICT', reason: 'price-unknown', state: 'price-unknown' },
  { code: 'PROVIDER_FAILED', reason: 'balance', state: 'balance' },
  { code: 'PROVIDER_FAILED', reason: 'auth', state: 'auth' },
] as const satisfies readonly { code: string; reason: string; state: CreditState }[];

/** The credit state a refusal or a failure stands for, by its code and typed reason; undefined for any other. */
export const creditStateOf = (
  code: string | undefined,
  reason: string | undefined,
): CreditState | undefined =>
  CREDIT_REFUSALS.find((row) => row.code === code && row.reason === reason)?.state;
