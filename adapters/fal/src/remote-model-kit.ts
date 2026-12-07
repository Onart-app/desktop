/**
 * What the adapters of the remote models that are made of rows (OpenRouter's catalog, the services on the OpenAI images wire) share:
 * how a studio id is folded from a provider's (and what is left out when two fold alike), and the pick of the value nearest to a frame.
 */
import { engineJobOf, ManifestSchema, REMOTE_PROVIDER_FACTS, sidesOf } from '@onart/contracts';

import type {
  EngineJob,
  Manifest,
  ModelAdapter,
  ProviderPrice,
  RemoteJobPayload,
  RemoteServiceId,
  ResolvedJob,
} from '@onart/contracts';

/**
 * The adapter of one row of a provider's own table: its manifest, and a pure `buildJob` that sends `{ endpoint: row.model, input }` to
 * the provider's engine. A row the studio cannot hold (`manifestOf` gives none) fails the start, naming the provider and the model.
 */
export const rowAdapter = <Row extends { readonly model: string }>(
  provider: string,
  row: Row,
  manifestOf: (row: Row) => Manifest | undefined,
  inputOf: (row: Row, job: ResolvedJob) => RemoteJobPayload['input'],
): ModelAdapter => {
  const manifest = manifestOf(row);
  if (manifest === undefined) {
    throw new Error(`the row of ${provider} ${row.model} makes no manifest`);
  }
  return {
    manifest,
    buildJob(job: ResolvedJob): EngineJob {
      const payload: RemoteJobPayload = { endpoint: row.model, input: inputOf(row, job) };
      return engineJobOf(job, manifest.engine, payload);
    },
  };
};

/** The studio's id of a model: the provider's id as lowercase words joined by `-`, behind `prefix-`, at most the id's length. */
export const remoteModelId = (prefix: string, id: string): string =>
  `${prefix}-${id.toLowerCase().replace(/[^a-z0-9.]+/g, '-')}`.slice(0, 64).replace(/-+$/, '');

/**
 * The adapters of one provider's models in the provider's order, with each model that has none (`undefined`: the studio cannot hold its
 * name in a manifest) and each one whose studio id an earlier model took (two provider ids that fold to the same words) left out.
 */
export const withoutClashes = (adapters: readonly (ModelAdapter | undefined)[]): ModelAdapter[] => {
  const taken = new Set<string>();
  return adapters.flatMap((adapter) => {
    if (adapter === undefined || taken.has(adapter.manifest.id)) {
      return [];
    }
    taken.add(adapter.manifest.id);
    return [adapter];
  });
};

/** The long sides of a model's three profiles: a sketch, a standard and a detail frame. */
export type ProfileLongs = readonly [number, number, number];

/** The three profiles every manifest ships, drawn at these long sides (a remote model has no steps of its own). */
export const profilesOf = ([sketch, standard, detail]: ProfileLongs) => ({
  sketch: { label: 'Sketch', longSide: sketch, steps: 1 },
  standard: { label: 'Standard', longSide: standard, steps: 1 },
  detail: { label: 'Detail', longSide: detail, steps: 1 },
});

/** The bounds of a frame's sides for a service that takes any size on a grid, and the long sides its profiles are drawn at (the detail one near 1536). */
export const dimensionsReach = (sides: {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}) => ({
  min: sides.min,
  max: sides.max,
  multipleOf: sides.step,
  longs: [512, 1024, Math.min(sides.max, Math.floor(1536 / sides.step) * sides.step)] as const,
});

/** The grid the studio lays a frame's sides on for a model that takes a list of sizes: the list's own sizes are all on it. */
const LIST_GRID = 16;

/** The bounds of a frame's sides and the long sides the profiles are drawn at for a model that takes a list of sizes `WxH`: the list's own. */
export const listReach = (values: readonly string[]) => {
  const sides = values.flatMap((value) => Object.values(sidesOf(value)));
  const longs = [
    ...new Set(values.map((value) => Math.max(...Object.values(sidesOf(value))))),
  ].sort((a, b) => a - b);
  const first = longs[0] ?? 1024;
  const last = longs.at(-1) ?? first;
  return {
    min: Math.min(...sides),
    max: Math.max(...sides),
    multipleOf: LIST_GRID,
    longs: [first, nearest(longs, (long) => Math.abs(long - 1024)) ?? first, last] as const,
  };
};

/** The bounds of a frame's sides, as `dimensionsReach`, `listReach` and the rows of a service that draws its own size give them. */
export interface SideReach {
  readonly min: number;
  readonly max: number;
  readonly multipleOf: number;
  readonly longs: ProfileLongs;
}

/** What the manifest of one row of a provider's table is made of. */
export interface RowManifestSpec {
  readonly provider: RemoteServiceId;
  /** The id of the row within the provider (`flux-schnell`); the studio's model id folds it behind the provider. */
  readonly id: string;
  /** The model's name as its provider writes it. */
  readonly name: string;
  /** The provider's own id of the model: the endpoint of a call. */
  readonly endpoint: string;
  readonly reach: SideReach;
  /** Whether the model takes a seed. */
  readonly seed: boolean;
  /** What the provider publishes for a call; absent where the service quotes each call. */
  readonly price?: ProviderPrice | undefined;
  /** The sizes the model takes, where it takes a list. */
  readonly sizes?: readonly string[] | undefined;
}

/** The manifest of a remote model that draws from a text; `undefined` when the studio cannot hold its names. */
export const manifestOfRow = (spec: RowManifestSpec): Manifest | undefined => {
  const { min, max, multipleOf, longs } = spec.reach;
  const service = REMOTE_PROVIDER_FACTS[spec.provider].name;
  return ManifestSchema.safeParse({
    id: remoteModelId(spec.provider, spec.id),
    version: '1.0.0',
    label: `${spec.name} (${service})`,
    engine: spec.provider,
    license: {
      name: `${spec.name} on ${service}`,
      commercial: 'unknown',
      note: `Runs on ${service}’s servers and is billed by ${service}; the model’s own licence has not been checked.`,
    },
    modes: { t2i: { label: 'Text to image' } },
    features: { negative: false, transparent: false, seed: spec.seed },
    limits: { minSide: min, maxSide: max, multipleOf },
    defaults: { steps: 1, cfg: 1 },
    profiles: profilesOf(longs),
    remote: {
      provider: spec.provider,
      endpoint: spec.endpoint,
      ...(spec.price === undefined ? {} : { price: spec.price }),
      ...(spec.sizes === undefined ? {} : { sizes: spec.sizes }),
    },
  }).data;
};

/** The seed a call is sent with: the job's own, or where the schema bounds it and the seed lies outside, the seed folded into the range, so one request always sends one seed. */
export const seedWithin = (
  range: { readonly min: number; readonly max: number } | undefined,
  seed: number,
): number => {
  if (range === undefined || (seed >= range.min && seed <= range.max)) {
    return seed;
  }
  const size = range.max - range.min + 1;
  return range.min + ((((seed - range.min) % size) + size) % size);
};

/** The value of `values` nearest to the frame by `distance`, the first on a tie. */
export const nearest = <T>(values: readonly T[], distance: (value: T) => number): T | undefined =>
  values.reduce<{ value: T; far: number } | undefined>((best, value) => {
    const far = distance(value);
    return best === undefined || far < best.far ? { value, far } : best;
  }, undefined)?.value;

/** A ratio `W:H` as the number it divides to. */
const ratioValue = (ratio: string): number => {
  const [width = 1, height = 1] = ratio.split(':').map(Number);
  return width / height;
};

/** The ratio `W:H` of `ratios` nearest to the frame's own, by how far their logarithms lie apart (a 2:1 is as far from 1:1 as 1:2 is). */
export const nearestRatio = (
  ratios: readonly string[],
  frame: { readonly width: number; readonly height: number },
): string | undefined =>
  nearest(ratios, (ratio) => Math.abs(Math.log(ratioValue(ratio) / (frame.width / frame.height))));
