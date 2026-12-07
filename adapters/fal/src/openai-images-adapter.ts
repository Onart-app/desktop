import {
  connectionHostOf,
  drawnSize,
  EDIT_MODE,
  engineJobOf,
  inputName,
  ManifestSchema,
  isRemoteProviderId,
  nearestListedSize,
  REMOTE_PROVIDER_FACTS,
} from '@onart/contracts';

import { OPENAI_IMAGES_ROWS, OPENAI_SIZES, SERVICE_RESPONSE_FORMAT } from './openai-images-rows.ts';
import {
  dimensionsReach,
  listReach,
  profilesOf,
  remoteModelId,
  withoutClashes,
} from './remote-model-kit.ts';

import type {
  EngineJob,
  Manifest,
  ModelAdapter,
  RemoteJobPayload,
  ResolvedJob,
} from '@onart/contracts';
import type { OpenAiImagesRow } from './openai-images-rows.ts';

/** The long sides a row's profiles are drawn at, and the bounds of a frame's sides. */
const reachOf = (row: OpenAiImagesRow) =>
  row.size.kind === 'dimensions' ? dimensionsReach(row.size) : listReach(row.size.values);

/** The name of a row's service as a person reads it: a connection's host, else the table's own name of the service. */
const serviceNameOf = (row: OpenAiImagesRow): string =>
  row.serviceName ??
  (isRemoteProviderId(row.service) ? REMOTE_PROVIDER_FACTS[row.service].name : row.service);

/** The manifest of one row: a remote model that draws from a text and, where the row says so, edits with references; `undefined` when the studio cannot hold its names. */
const manifestOf = (row: OpenAiImagesRow): Manifest | undefined => {
  const { min, max, multipleOf, longs } = reachOf(row);
  const service = serviceNameOf(row);
  return ManifestSchema.safeParse({
    id: remoteModelId(row.service, row.model),
    version: '1.0.0',
    label: `${row.name} (${service})`,
    engine: row.service,
    license: {
      name: `${row.name} on ${service}`,
      commercial: 'unknown',
      note: `Runs on ${service}’s servers and is billed by ${service}; the model’s own licence has not been checked.`,
    },
    modes: {
      t2i: { label: 'Text to image' },
      ...(row.edit === undefined
        ? {}
        : { [EDIT_MODE]: { label: 'Edit', refs: { min: 1, max: row.edit } } }),
    },
    features: { negative: false, transparent: false, seed: row.seed === true },
    limits: { minSide: min, maxSide: max, multipleOf },
    defaults: { steps: 1, cfg: 1 },
    profiles: profilesOf(longs),
    remote: {
      provider: row.service,
      endpoint: row.model,
      ...(row.price === undefined ? {} : { price: row.price }),
      ...(row.size.kind === 'list' ? { sizes: row.size.values } : {}),
    },
  }).data;
};

/**
 * The input of a call (`POST {address}/images/generations`, or `/images/edits` with `references`): the model, the prompt, one picture,
 * the fields the row always sends, the size as the service takes it (the listed size nearest to the frame, or its width and height) and
 * the seed. The names in `references` are the staged pictures the engine sends with an edit.
 */
const inputOf = (row: OpenAiImagesRow, job: ResolvedJob): RemoteJobPayload['input'] => {
  const frame = drawnSize(job);
  const format = SERVICE_RESPONSE_FORMAT[row.service];
  return {
    model: row.model,
    prompt: job.promptResolved,
    n: 1,
    ...row.fixed,
    ...(format === undefined ? {} : { response_format: format }),
    ...(row.size.kind === 'list'
      ? { size: nearestListedSize(row.size.values, frame) }
      : { width: frame.width, height: frame.height }),
    ...(row.seed === true ? { seed: job.seed } : {}),
    ...(job.refs.length === 0 || row.edit === undefined
      ? {}
      : { references: job.refs.map(inputName) }),
  };
};

/** The adapter of one row: `buildJob` is pure and returns `{ endpoint, input }` for the service's engine. */
const adapterOf = (row: OpenAiImagesRow): ModelAdapter | undefined => {
  const manifest = manifestOf(row);
  return manifest === undefined
    ? undefined
    : {
        manifest,
        buildJob(job: ResolvedJob): EngineJob {
          const payload: RemoteJobPayload = { endpoint: row.model, input: inputOf(row, job) };
          return engineJobOf(job, manifest.engine, payload);
        },
      };
};

/** The adapters of OpenAI, Together AI and Recraft's models, one per row, in the rows' order; a row the studio cannot hold fails the start. */
export const openAiImagesAdapters = (): ModelAdapter[] =>
  OPENAI_IMAGES_ROWS.map((row) => {
    const adapter = adapterOf(row);
    if (adapter === undefined) {
      throw new Error(`the row of ${row.service} ${row.model} makes no manifest`);
    }
    return adapter;
  });

/** What the studio holds of one connection of a general protocol, which its models are made from. */
export interface OpenAiCompatibleConnection {
  /** The connection's id (`openai-compatible-1`): the model's provider and its engine. */
  readonly id: string;
  /** The connection's address as stored; its host names the models in the «Модель» menu. */
  readonly address: string;
  /** The models picked from the service, by the service's own ids. */
  readonly models: readonly string[];
}

/** The models of a connection of the general OpenAI-compatible protocol: text to image, at the OpenAI images API's three sizes, with no price. */
const connectionRow = (connection: OpenAiCompatibleConnection, model: string): OpenAiImagesRow => ({
  service: connection.id,
  serviceName: connectionHostOf(connection.address),
  model,
  name: model,
  size: { kind: 'list', values: OPENAI_SIZES },
});

/**
 * The adapters of the models picked on the connections, one per model in the connections' order, each made as a row of its connection: the
 * studio id folds the connection's id and the model's name (a model whose id an earlier one took, or whose name no manifest holds, is left
 * out). A connection's models have no price, so a limit refuses them and no limit records them as calls with no price.
 */
export const openAiCompatibleAdapters = (
  connections: readonly OpenAiCompatibleConnection[],
): ModelAdapter[] =>
  withoutClashes(
    connections.flatMap((connection) =>
      connection.models.map((model) => adapterOf(connectionRow(connection, model))),
    ),
  );
