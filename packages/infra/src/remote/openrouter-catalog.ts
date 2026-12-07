import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import {
  AppError,
  RATIO,
  RemoteCatalogModelSchema,
  remoteSizeValue,
  type ProviderPrice,
  type RemoteCatalogModel,
  SPEND_CURRENCY,
} from '@onart/contracts';
import { z } from 'zod';

import { writeAtomic } from '../files/atomic-file.ts';

import type { OpenRouterClient } from './openrouter-client.ts';

/** How long a read of the provider's catalog stands before the next one: the list is read at most once a day (and on a key change). */
export const CATALOG_REFRESH_MS = 24 * 60 * 60_000;

/** How many of a catalog's per-model price reads are in flight at once. */
const PRICE_READS_AT_ONCE = 4;

/** What the catalog's file keeps: when the list was read, a short fingerprint of the key it was read with (never the key) and the list. */
const CatalogFileSchema = z.object({
  at: z.number().nonnegative(),
  keyHash: z.string().min(1),
  models: z.array(RemoteCatalogModelSchema),
});
type CatalogFile = z.infer<typeof CatalogFileSchema>;

/** The catalog of the image models OpenRouter lists, as the studio keeps it. */
export interface OpenRouterCatalog {
  /**
   * The kept list of models the key now stored can call: a new array only when a read changed it; empty while no key is stored, and
   * while the list kept is of another key.
   */
  readonly models: () => readonly RemoteCatalogModel[];
  /** Reads the kept list from the data folder, once; until it is read, nothing is listed. Never rejects: a file that cannot be read is no list. */
  readonly load: () => Promise<void>;
  /**
   * Reads the kept list (as `load`), then reads the provider's list when it must: the key is new or changed, nothing
   * was read, or the last read is a day old. With no key it makes no request. A failed read leaves the last kept list of this key.
   * @throws {AppError} `PROVIDER_FAILED` when the provider cannot be reached or refuses the key and no list of this key is kept.
   */
  readonly ensure: (signal: AbortSignal) => Promise<void>;
  /** What each listed model bills, by id: the read of {@link OpenRouterCatalog.ensure}, then the kept prices; undefined while no key is stored. */
  readonly prices: (signal: AbortSignal) => Promise<Record<string, ProviderPrice> | undefined>;
}

/** What the catalog is built from. */
export interface OpenRouterCatalogDeps {
  readonly client: OpenRouterClient;
  /** The file the list is kept in (inside the data folder). */
  readonly file: string;
  /** The key now in force; undefined or empty when none is stored. */
  readonly key: () => string | undefined;
  /** The clock, in ms. */
  readonly now: () => number;
}

/** The list while there is none: one array, so a reader that compares lists by identity sees no change. */
const NONE: readonly RemoteCatalogModel[] = [];

/** A short fingerprint of a key: enough to tell that the key changed, never enough to use it. */
const fingerprintOf = (key: string): string =>
  createHash('sha256').update(key).digest('hex').slice(0, 16);

/** The names a modalities list holds: each entry is a word or an object with its `type`. */
const modalitiesOf = (list: readonly unknown[] | undefined): string[] | undefined =>
  list?.flatMap((entry) => {
    if (typeof entry === 'string') {
      return [entry];
    }
    const type = z.object({ type: z.string() }).safeParse(entry).data?.type;
    return type === undefined ? [] : [type];
  });

const ParameterSchema = z.looseObject({
  values: z.array(z.union([z.string(), z.number()])).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});

const ModelSchema = z.looseObject({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200).optional(),
  supported_parameters: z
    .union([z.record(z.string(), ParameterSchema), z.array(z.string())])
    .optional(),
  input_modalities: z.array(z.unknown()).optional(),
  output_modalities: z.array(z.unknown()).optional(),
  architecture: z
    .looseObject({
      input_modalities: z.array(z.unknown()).optional(),
      output_modalities: z.array(z.unknown()).optional(),
    })
    .optional(),
});

/** A model the studio can fill a request for, before its price is read. */
type Candidate = Omit<RemoteCatalogModel, 'price'>;

/** The values of a parameter of the model's list as words, none for a parameter the model does not take. */
const valuesOf = (
  parameters: z.infer<typeof ModelSchema>['supported_parameters'],
  name: string,
): string[] | undefined => {
  if (parameters === undefined) {
    return undefined;
  }
  if (Array.isArray(parameters)) {
    return parameters.includes(name) ? [] : undefined;
  }
  const one = parameters[name];
  return one === undefined ? undefined : (one.values ?? []).map(String);
};

/** How many reference pictures the model's list says a request sends (`input_references`); none for a model that takes none. */
const referencesOf = (
  parameters: z.infer<typeof ModelSchema>['supported_parameters'],
): Candidate['references'] => {
  const one = Array.isArray(parameters) ? undefined : parameters?.input_references;
  return one?.max === undefined || one.max < 1
    ? undefined
    : { min: Math.max(0, Math.floor(one.min ?? 0)), max: Math.floor(one.max) };
};

/** The size control the model's own list offers: `resolution`, else `size`, with the values the studio can place. */
const sizeOf = (
  parameters: z.infer<typeof ModelSchema>['supported_parameters'],
): Candidate['size'] => {
  for (const field of ['resolution', 'size'] as const) {
    const values = (valuesOf(parameters, field) ?? []).filter(
      (value) => value.length <= 20 && remoteSizeValue(value) !== undefined,
    );
    if (values.length > 0) {
      return { field, values };
    }
  }
  return undefined;
};

/** Whether a request can fill the model's prompt (text) and its output is a picture. */
const fitsRequest = (model: z.infer<typeof ModelSchema>): boolean => {
  const input = modalitiesOf(model.input_modalities ?? model.architecture?.input_modalities);
  const output = modalitiesOf(model.output_modalities ?? model.architecture?.output_modalities);
  return output?.includes('image') === true && (input === undefined || input.includes('text'));
};

/** The model as a candidate: a request can fill its prompt and its output is a picture; else it is left out. */
const candidateOf = (raw: unknown): Candidate | undefined => {
  const model = ModelSchema.safeParse(raw).data;
  if (model === undefined || !fitsRequest(model)) {
    return undefined;
  }
  const parameters = model.supported_parameters;
  const aspects = (valuesOf(parameters, 'aspect_ratio') ?? []).filter((value) => RATIO.test(value));
  const size = sizeOf(parameters);
  const references = referencesOf(parameters);
  return {
    id: model.id,
    name: model.name ?? model.id,
    ...(aspects.length === 0 ? {} : { aspects }),
    ...(size === undefined ? {} : { size }),
    ...(references === undefined ? {} : { references }),
    seed: valuesOf(parameters, 'seed') !== undefined,
  };
};

const PricingEntrySchema = z.looseObject({
  billable: z.string().optional(),
  unit: z.string(),
  cost_usd: z.union([z.number(), z.string()]),
  variant: z.string().optional(),
});

/** The endpoints of a model's answer, wherever the provider nests them (`data`, `data.endpoints` or `endpoints`). */
const endpointsOf = (body: unknown): unknown[] => {
  const parsed = z
    .looseObject({
      data: z
        .union([
          z.array(z.unknown()),
          z.looseObject({ endpoints: z.array(z.unknown()).optional() }),
        ])
        .optional(),
      endpoints: z.array(z.unknown()).optional(),
    })
    .safeParse(body).data;
  const data = parsed?.data;
  return (Array.isArray(data) ? data : (data?.endpoints ?? parsed?.endpoints)) ?? [];
};

/** The unit a price entry bills in, as the studio counts it; undefined for a token or any other unit. */
const priceUnitOf = (unit: string): ProviderPrice['unit'] | undefined => {
  if (/^images?$/i.test(unit)) {
    return 'image';
  }
  return /^mega-?pixels?$/i.test(unit) ? 'megapixel' : undefined;
};

/** What the endpoints of one model state, the dearest of each: the picture's price flat or by resolution tier (its long side), the per-request surcharge, a reference's price. */
interface Quotes {
  unit?: ProviderPrice['unit'];
  flat?: number;
  tiers: Map<number, number>;
  surcharge: number;
  reference: number;
}

/** Raises `table`'s entry at `key` to `amount` when it is dearer: the request is routed to any endpoint, so a limit is judged by the highest. */
const dearest = (table: Map<number, number>, key: number, amount: number): void => {
  table.set(key, Math.max(table.get(key) ?? 0, amount));
};

/** An output picture's entry: its price flat, or by the resolution its variant names; a variant that is no resolution (a quality, a style or moodboard reference) prices a request the studio does not send. */
const quotePicture = (
  quotes: Quotes,
  unit: ProviderPrice['unit'],
  variant: string | undefined,
  amount: number,
): void => {
  quotes.unit = unit;
  if (variant === undefined) {
    quotes.flat = Math.max(quotes.flat ?? 0, amount);
    return;
  }
  const long = remoteSizeValue(variant)?.long;
  if (long !== undefined) {
    dearest(quotes.tiers, long, amount);
  }
};

/** A pricing entry the provider wrote with a sum the studio can count: the entry and its amount. */
const pricedEntryOf = (
  entry: unknown,
): { parsed: z.infer<typeof PricingEntrySchema>; amount: number } | undefined => {
  const parsed = PricingEntrySchema.safeParse(entry).data;
  const amount = Number(parsed?.cost_usd);
  return parsed === undefined || !Number.isFinite(amount) || amount < 0
    ? undefined
    : { parsed, amount };
};

/** What a pricing entry is the price of, by what it bills and its unit; undefined for an input the studio sends none of. */
const entryKindOf = (
  billable: string,
  unit: string,
): 'reference' | 'surcharge' | 'picture' | undefined => {
  if (/^input_(reference|image)$/i.test(billable)) {
    return 'reference';
  }
  if (/^input/i.test(billable)) {
    return undefined;
  }
  return unit === 'request' ? 'surcharge' : 'picture';
};

/** What one pricing entry adds to the quotes: an output picture's price, a surcharge per request, a reference picture's price; any other input (a font, a text) is not sent. */
const quote = (quotes: Quotes, entry: unknown): void => {
  const found = pricedEntryOf(entry);
  if (found === undefined) {
    return;
  }
  const { parsed, amount } = found;
  const unit = priceUnitOf(parsed.unit);
  switch (entryKindOf(parsed.billable ?? '', parsed.unit)) {
    case 'reference':
      quotes.reference = unit === 'image' ? Math.max(quotes.reference, amount) : quotes.reference;
      break;
    case 'surcharge':
      // a surcharge that names a feature (a variant) prices a request that sends it; the studio sends none
      quotes.surcharge =
        parsed.variant === undefined ? Math.max(quotes.surcharge, amount) : quotes.surcharge;
      break;
    case 'picture':
      if (unit !== undefined && (quotes.unit ?? unit) === unit) {
        quotePicture(quotes, unit, parsed.variant, amount);
      }
      break;
    default:
      break; // a font or a text the studio sends none of
  }
};

/** The tiers' table: each tier with its price, the flat price standing for the smallest tier of the model's own sizes that no tier names. */
const tableOf = (quotes: Quotes, sizes: Candidate['size']): { upTo: number; amount: number }[] => {
  const tiers = new Map(quotes.tiers);
  if (quotes.flat !== undefined && tiers.size > 0) {
    const unnamed = (sizes?.values ?? [])
      .flatMap((value) => remoteSizeValue(value)?.long ?? [])
      .filter((long) => !tiers.has(long))
      .sort((a, b) => a - b)[0];
    if (unnamed !== undefined) {
      tiers.set(unnamed, quotes.flat);
    }
  }
  return [...tiers].sort(([a], [b]) => a - b).map(([upTo, amount]) => ({ upTo, amount }));
};

/**
 * What a call of the model is billed at, from the entries every endpoint states for it: a price per picture or per megapixel, flat or
 * by the resolution tier (a table by size: a long side above the largest tier has none), with the surcharge each request carries and
 * the price of each reference picture. A flat price beside tiers is the price of the smallest tier of the model's own sizes that no tier
 * names. No price per picture or megapixel: the model has none the studio can estimate.
 */
const priceOfEndpoints = (body: unknown, sizes: Candidate['size']): ProviderPrice | undefined => {
  const quotes: Quotes = { tiers: new Map(), surcharge: 0, reference: 0 };
  endpointsOf(body)
    .flatMap(
      (endpoint) =>
        z.looseObject({ pricing: z.array(z.unknown()) }).safeParse(endpoint).data?.pricing ?? [],
    )
    .forEach((entry) => {
      quote(quotes, entry);
    });
  const { unit, flat } = quotes;
  const table = tableOf(quotes, sizes);
  if (unit === undefined || (flat === undefined && table.length === 0)) {
    return undefined;
  }
  return {
    amount: table.length === 0 ? (flat ?? 0) : Math.min(...table.map((one) => one.amount)),
    unit,
    currency: SPEND_CURRENCY,
    ...(table.length === 0 ? {} : { sizes: table }),
    ...(quotes.surcharge > 0 ? { surcharge: quotes.surcharge } : {}),
    ...(quotes.reference > 0 ? { reference: quotes.reference } : {}),
  };
};

/** Runs `work` over `items`, `limit` at a time, answering in the items' order; the first failure ends it. */
const mapLimited = async <In, Out>(
  items: readonly In[],
  limit: number,
  work: (item: In) => Promise<Out>,
): Promise<Out[]> => {
  const out: Out[] = new Array<Out>(items.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const at = next;
      next += 1;
      out[at] = await work(items[at] as In);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return out;
};

/** Reads the provider's catalog: its image models, each with the price one endpoint of it bills; a model with no such price is left out. */
const readCatalog = async (
  client: OpenRouterClient,
  signal: AbortSignal,
): Promise<RemoteCatalogModel[]> => {
  const seen = new Set<string>();
  const candidates = (await client.models(signal)).flatMap((raw) => {
    const one = candidateOf(raw);
    if (one === undefined || seen.has(one.id)) {
      return [];
    }
    seen.add(one.id);
    return [one];
  });
  const priced = await mapLimited(candidates, PRICE_READS_AT_ONCE, async (one) => {
    try {
      const price = priceOfEndpoints(await client.endpoints(one.id, signal), one.size);
      return price === undefined ? [] : [{ ...one, price }];
    } catch (error) {
      // one model's page the provider does not know leaves that model out; no answer, a refused key or a limit ends the whole read
      if (error instanceof AppError && error.details?.reason === 'other') {
        return [];
      }
      throw error;
    }
  });
  return priced.flat();
};

/** The list the data folder keeps, or none (no file, or one the studio cannot read). */
const readKept = async (file: string): Promise<CatalogFile | undefined> => {
  try {
    return CatalogFileSchema.parse(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    return undefined; // a file that is missing or not ours is no list: the next read makes a new one
  }
};

/**
 * The catalog of OpenRouter's image models: read from its API (`GET /api/v1/images/models` and each model's endpoints for the price), at
 * most once a day and on a key change, kept in the data folder; offline or failing, the last kept list stands. A model is kept only
 * when its output is a picture, its prompt is text and an endpoint bills per picture or per megapixel, so its price is known before a call.
 */
export const makeOpenRouterCatalog = (deps: OpenRouterCatalogDeps): OpenRouterCatalog => {
  let held: CatalogFile | undefined;
  let loaded: Promise<void> | undefined;
  let reading: { readonly keyHash: string; readonly done: Promise<void> } | undefined;

  const load = (): Promise<void> => {
    loaded ??= readKept(deps.file).then((kept) => {
      held ??= kept;
    });
    return loaded;
  };
  const heldFor = (key: string | undefined): CatalogFile | undefined =>
    key !== undefined && key !== '' && held?.keyHash === fingerprintOf(key) ? held : undefined;

  const read = async (key: string, signal: AbortSignal): Promise<void> => {
    const keyHash = fingerprintOf(key);
    try {
      const models = await readCatalog(deps.client, signal);
      held = { at: deps.now(), keyHash, models };
      await writeAtomic(deps.file, JSON.stringify(held));
    } catch (error) {
      if (heldFor(key) === undefined) {
        throw error;
      }
      // the list kept for this key stands: the provider is away or refused a read, and a model already listed is still callable
    }
  };

  const ensure = async (signal: AbortSignal): Promise<void> => {
    const key = deps.key();
    if (key === undefined || key === '') {
      return; // no key, no request
    }
    await load();
    const kept = heldFor(key);
    if (kept !== undefined && deps.now() - kept.at < CATALOG_REFRESH_MS) {
      return;
    }
    const keyHash = fingerprintOf(key);
    if (reading?.keyHash !== keyHash) {
      const done = read(key, signal).finally(() => {
        if (reading?.done === done) {
          reading = undefined;
        }
      });
      reading = { keyHash, done };
    }
    await reading.done;
  };

  return {
    models: () => heldFor(deps.key())?.models ?? NONE,
    load,
    ensure,
    prices: async (signal) => {
      await ensure(signal);
      const kept = heldFor(deps.key());
      return kept === undefined
        ? undefined
        : Object.fromEntries(kept.models.map((model) => [model.id, model.price]));
    },
  };
};
