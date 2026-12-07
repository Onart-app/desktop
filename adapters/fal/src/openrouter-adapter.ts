import {
  drawnSize,
  EDIT_MODE,
  engineJobOf,
  inputName,
  ManifestSchema,
  remoteSizeValue,
} from '@onart/contracts';

import { nearest, remoteModelId, withoutClashes } from './remote-model-kit.ts';

import type {
  EngineJob,
  Manifest,
  ModelAdapter,
  RemoteCatalogModel,
  RemoteJobPayload,
  ResolvedJob,
} from '@onart/contracts';

/** The provider's id of OpenRouter in a manifest, its `engine` and the prefix of every model's id. */
const PROVIDER = 'openrouter';

/** The sides a frame of an OpenRouter model may have: the grid is the studio's own (the provider is given a ratio and a tier, not pixels). */
const MIN_SIDE = 256;
const GRID = 16;
const DEFAULT_MAX_SIDE = 2048;
const LARGEST_MAX_SIDE = 4096;

/** The longest side the model's own size list names, rounded up to the grid; {@link DEFAULT_MAX_SIDE} when it names none. */
const maxSideOf = (model: RemoteCatalogModel): number => {
  const longest = Math.max(
    DEFAULT_MAX_SIDE,
    ...(model.size?.values.flatMap((value) => remoteSizeValue(value)?.long ?? []) ?? []),
  );
  return Math.ceil(Math.min(longest, LARGEST_MAX_SIDE) / GRID) * GRID;
};

/**
 * The modes of a model: text to image, and the edit with the references the model takes; a model that needs a reference picture
 * (`min` of 1 or more) has the edit alone, since a prompt alone would fail at the provider.
 */
const modesOf = (model: RemoteCatalogModel): Manifest['modes'] => {
  const { references } = model;
  const edit =
    references === undefined
      ? {}
      : {
          [EDIT_MODE]: {
            label: 'Edit',
            refs: { min: Math.max(1, references.min), max: references.max },
          },
        };
  return references !== undefined && references.min >= 1
    ? edit
    : { t2i: { label: 'Text to image' }, ...edit };
};

/** The manifest of one model of the provider's catalog: a remote model whose modes and controls are the ones its parameter list offered. */
const manifestOf = (model: RemoteCatalogModel): unknown => {
  const maxSide = maxSideOf(model);
  const side = (longSide: number) => Math.min(longSide, maxSide);
  return {
    id: remoteModelId(PROVIDER, model.id),
    version: '1.0.0',
    label: `${model.name} (OpenRouter)`,
    engine: PROVIDER,
    license: {
      name: `${model.name} on OpenRouter`,
      commercial: 'unknown',
      note: 'Runs on OpenRouter’s servers and is billed by OpenRouter; the model’s own licence has not been checked.',
    },
    modes: modesOf(model),
    features: { negative: false, transparent: false, seed: model.seed },
    limits: { minSide: MIN_SIDE, maxSide, multipleOf: GRID },
    defaults: { steps: 1, cfg: 1 },
    profiles: {
      sketch: { label: 'Sketch', longSide: side(512), steps: 1 },
      standard: { label: 'Standard', longSide: side(1024), steps: 1 },
      detail: { label: 'Detail', longSide: side(1536), steps: 1 },
    },
    ...(model.aspects === undefined ? {} : { aspects: model.aspects }),
    remote: { provider: PROVIDER, endpoint: model.id },
  };
};

const ratioOf = (value: string): number => {
  const [width, height] = value.split(':').map(Number);
  return (width ?? 1) / (height ?? 1);
};

/**
 * The size value a frame is asked at: of the tiers the model names by their long side (`1K`) the smallest that covers the frame's long side
 * (the largest when none does), so what is asked is what the price table of the tiers prices; of exact sizes (`2048x1024`) the nearest.
 */
const sizeFor = (values: readonly string[], width: number, height: number): string | undefined => {
  const placed = values.flatMap((value) => {
    const size = remoteSizeValue(value);
    return size === undefined ? [] : [{ value, ...size }];
  });
  const tiers = placed.filter((one) => one.short === undefined).sort((a, b) => a.long - b.long);
  const long = Math.max(width, height);
  if (tiers.length > 0 && tiers.length === placed.length) {
    return (tiers.find((one) => one.long >= long) ?? tiers.at(-1))?.value;
  }
  return nearest(
    placed,
    (one) =>
      Math.abs(one.long - long) +
      (one.short === undefined ? 0 : Math.abs(one.short - Math.min(width, height))),
  )?.value;
};

/**
 * The input of a call (`POST /api/v1/images`): the model, the prompt, one picture as a PNG, and the controls the model's own list offers:
 * the aspect ratio nearest to the frame's shape, the size (see {@link sizeFor}) and the seed. The names in `references` are the staged
 * pictures the engine sends along.
 */
const inputOf = (model: RemoteCatalogModel, job: ResolvedJob): RemoteJobPayload['input'] => {
  const { width, height } = drawnSize(job);
  const aspect = nearest(model.aspects ?? [], (value) =>
    Math.abs(Math.log(ratioOf(value) / (width / height))),
  );
  const size = sizeFor(model.size?.values ?? [], width, height);
  return {
    model: model.id,
    prompt: job.promptResolved,
    n: 1,
    output_format: 'png',
    ...(aspect === undefined ? {} : { aspect_ratio: aspect }),
    ...(size === undefined || model.size === undefined ? {} : { [model.size.field]: size }),
    ...(model.seed ? { seed: job.seed } : {}),
    ...(job.refs.length === 0 || model.references === undefined
      ? {}
      : { references: job.refs.map(inputName) }),
  };
};

/** The adapter of one model of OpenRouter's catalog: `buildJob` is pure and returns `{ endpoint, input }` for the provider's engine. */
const adapterOf = (model: RemoteCatalogModel): ModelAdapter | undefined => {
  const parsed = ManifestSchema.safeParse(manifestOf(model));
  if (!parsed.success) {
    return undefined; // a model whose name or id the studio cannot hold in a manifest is left out
  }
  const manifest: Manifest = parsed.data;
  return {
    manifest,
    buildJob(job: ResolvedJob): EngineJob {
      const payload: RemoteJobPayload = { endpoint: model.id, input: inputOf(model, job) };
      return engineJobOf(job, manifest.engine, payload);
    },
  };
};

/**
 * The adapters of OpenRouter's catalog, one per model, in the catalog's order. A model whose studio id is taken by an earlier one (two
 * provider ids that fold to the same words) or that no manifest can hold is left out.
 */
export const openRouterAdapters = (models: readonly RemoteCatalogModel[]): ModelAdapter[] =>
  withoutClashes(models.map(adapterOf));
