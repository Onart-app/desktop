import { REMOTE_PROVIDER_IDS } from '@onart/contracts';
import { makeListModels, modelFilesSummary, previewDecoderOf } from '@onart/core';

import { STUB_ENGINE } from './adapters.ts';

import type {
  Manifest,
  ModelFilesSummary,
  ModelId,
  ModelInfo,
  ModelListInput,
  ProviderPrice,
} from '@onart/contracts';
import type {
  AdapterRegistry,
  DecoderFacts,
  FilePresence,
  FitModel,
  ListModels,
} from '@onart/core';

/** What {@link buildListModels} judges with. */
export interface ListModelsDeps {
  adapters: AdapterRegistry;
  /** Which files of a model are here (`ModelFilesRoutes.presence`: name and size, never a hash). */
  presence: (manifest: Manifest) => Promise<FilePresence[]>;
  /** The files a model loads (the studio's ONE `chosenVariants`). */
  chosenVariants: (model: string) => Readonly<Record<string, string>>;
  /** The model of the user's latest job: the default model while it is listed (`makeListModels`). */
  latestUserModel: () => ModelId | undefined;
  /** What the engine reported of held models' latents: the decoder each model's sharp preview needs. */
  decoderFacts: Pick<DecoderFacts, 'of'>;
  /**
   * Whether a provider's key is stored, read at each call. A remote model is listed only while it is; absent: no key is stored, so
   * no remote model is listed.
   */
  remoteKeySet?: ((provider: string) => boolean) | undefined;
  /** The price a provider's last read gave for an endpoint (`PriceBook.peek`); a remote row carries none while it is unknown or this is absent. */
  priceOf?: ((provider: string, endpoint: string) => ProviderPrice | undefined) | undefined;
  /** Asks for the provider's prices to be read when they are due (`PriceBook.ensure`, never awaited here: a list never waits on a provider). */
  warmPrices?: ((provider: string) => void) | undefined;
}

/** The installed models with the preview decoder each needs: what a decoder row of the helper catalog says it fits (`models.list`'s own answer, narrowed). */
export const buildFitModels = (deps: ListModelsDeps): (() => Promise<FitModel[]>) => {
  const listModels = buildListModels(deps);
  return async () =>
    (await listModels()).map(({ id, name, previewDecoder }) => ({ id, name, previewDecoder }));
};

/** The models as a frame search knows them: each id with the name the user reads (the manifest's label), asked at each call. */
export const searchModels = (adapters: AdapterRegistry) => () =>
  adapters.list().map(({ manifest: { id, label } }) => ({ id, label }));

/**
 * `models.list`: a model with `sources` is listed only when its chosen files are all on this PC, a hand
 * adapter like a catalog entry, so the parameters panel never offers a model that cannot run; with `missing` also when they are not,
 * each carrying where its files stand. A model with no `sources` (the test stub) is always listed. Judged by file name and size, not
 * by hash. The default model is marked among the listed ones and is never one whose files are missing; a PC with none
 * gets an empty list and no default. A remote model is listed only while its provider's key is stored. A model whose preview decoder is known (`decoderFacts`, else its manifest's hint) carries it as `previewDecoder`.
 */
export const buildListModels =
  ({
    adapters,
    presence,
    chosenVariants,
    latestUserModel,
    decoderFacts,
    remoteKeySet,
    priceOf,
    warmPrices,
  }: ListModelsDeps) =>
  async (input?: ModelListInput): Promise<ModelInfo[]> => {
    // a remote model has no files and is listed only while its provider's key is stored: until then nothing changes in the list
    const all = adapters
      .list()
      .filter(
        ({ manifest: { remote } }) =>
          remote === undefined || remoteKeySet?.(remote.provider) === true,
      );
    // every connected provider is asked for its prices, one with no model listed yet too: a provider's catalog is read by that ask
    REMOTE_PROVIDER_IDS.filter((provider) => remoteKeySet?.(provider) === true).forEach(
      (provider) => warmPrices?.(provider),
    );
    const files = new Map<string, ModelFilesSummary>();
    await Promise.all(
      all.map(async ({ manifest }) => {
        if (manifest.sources !== undefined) {
          files.set(
            manifest.id,
            modelFilesSummary(manifest, await presence(manifest), chosenVariants(manifest.id)),
          );
        }
      }),
    );
    const describeOver = (listed: typeof all): ModelInfo[] => {
      const describe: ListModels = makeListModels({
        adapters: { get: (model) => adapters.get(model), list: () => listed },
        latestUserModel,
        isTestModel: (model) => model.engine === STUB_ENGINE,
      });
      return describe().map((model) => {
        const summary = files.get(model.id);
        const manifest = adapters.get(model.id)?.manifest;
        const decoder =
          manifest === undefined ? undefined : previewDecoderOf(manifest, decoderFacts);
        const price =
          manifest?.remote === undefined
            ? undefined
            : priceOf?.(manifest.remote.provider, manifest.remote.endpoint);
        return {
          ...model,
          ...(model.remote === undefined || price === undefined
            ? {}
            : { remote: { ...model.remote, price } }),
          ...(summary === undefined ? {} : { files: summary }),
          ...(decoder === undefined ? {} : { previewDecoder: decoder }),
        };
      });
    };
    const whole = describeOver(
      all.filter(
        ({ manifest }) => (files.get(manifest.id)?.installed ?? 'complete') === 'complete',
      ),
    );
    if (input?.missing !== true) {
      return whole;
    }
    // the default is chosen among the models that can run, whatever else is listed
    const defaultId = whole.find((model) => model.default === true)?.id;
    return describeOver(all).map((model) => {
      const unmarked: ModelInfo = { ...model };
      delete unmarked.default;
      return model.id === defaultId ? { ...unmarked, default: true as const } : unmarked;
    });
  };
