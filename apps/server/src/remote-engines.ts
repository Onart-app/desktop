/**
 * The engines of the models that run on a provider's servers (fal's queue, OpenRouter's images, the services on the OpenAI images wire,
 * Black Forest Labs', Google Gemini's, Ideogram's, Runware's, Replicate's and Higgsfield's),
 * their price readers and OpenRouter's catalog, built from the studio's engine context: the live config gives each key, a test brings the
 * address and `fetch`.
 */
import { join } from 'node:path';

import {
  bflAdapters,
  geminiAdapters,
  ideogramAdapters,
  openAiCompatibleAdapters,
  openAiImagesAdapters,
  openRouterAdapters,
  replicateAdapters,
  runwareAdapters,
} from '@onart/fal';
import { REMOTE_PROVIDER_FACTS, REMOTE_SERVICE_IDS } from '@onart/contracts';
import {
  FAL_PRICE_READ_MS,
  FAL_PRICING_URL,
  FAL_QUEUE_URL,
  makeFalClient,
  makeFalEngine,
  makeImageTranscoder,
  makeOpenAiImagesClient,
  makeOpenAiImagesEngine,
  makeOpenRouterCatalog,
  makeOpenRouterClient,
  makeOpenRouterEngine,
  OPENROUTER_URL,
  systemSleep,
} from '@onart/infra';

import { joinedAdapters } from './adapters.ts';
import {
  bflEntry,
  checkKeyOf,
  geminiEntry,
  higgsfieldEntry,
  ideogramEntry,
  remoteEngineDir,
  remoteEntry,
  remoteKeyFor,
  replicateEntry,
  runwareEntry,
} from './remote-keyed-engines.ts';
import { connectionsOf, remoteKeyOf } from './settings-cloud.ts';

import type { ServiceKeyCheck } from './cloud-check.ts';
import type { StudioConfig } from './config.ts';
import type { EngineSetupContext } from './engines.ts';
import type { ModelAdapter, RemoteCatalogModel, RemoteServiceId } from '@onart/contracts';
import type { EngineEntry, EngineRegistry, PriceReader } from '@onart/core';
import type { FalClient } from '@onart/infra';

/** The context a call to fal reads: the live config for the key, and the test's address and `fetch`. */
type FalContext = Pick<EngineSetupContext, 'config' | 'liveConfig' | 'fal'>;

/** fal's client: the queue's address and the platform's, which a test serves from one port. */
const falClientOf = (context: FalContext): FalClient =>
  makeFalClient({
    baseUrl: context.fal?.baseUrl ?? FAL_QUEUE_URL,
    pricingUrl: context.fal?.baseUrl ?? FAL_PRICING_URL,
    key: remoteKeyFor(context, 'fal'),
    fetch: context.fal?.fetch ?? fetch,
    sleep: systemSleep,
  });

/**
 * Reads the prices of fal's models, once a key is stored (never before: with none no request is made). A read is bounded
 * ({@link FAL_PRICE_READ_MS}) and stops with the signal it is given.
 */
const falPrices = (context: FalContext): PriceReader => {
  const client = falClientOf(context);
  return (_provider, endpoints, signal) =>
    client.prices(endpoints, AbortSignal.any([signal, AbortSignal.timeout(FAL_PRICE_READ_MS)]));
};

/** The engine of the models that run on fal's servers (the queue API). */
const falEntry = (
  context: Pick<EngineSetupContext, 'dataDir' | 'config' | 'liveConfig' | 'fal'>,
): EngineEntry =>
  remoteEntry(context, 'fal', {
    engine: makeFalEngine({
      engineDir: remoteEngineDir(context.dataDir, 'fal'),
      client: falClientOf(context),
      transcoder: makeImageTranscoder(),
      sleep: systemSleep,
      now: Date.now,
    }),
    version: 'fal queue',
    lock: 'fal.queue.1',
  });

/** How long a read of OpenRouter's catalog, its price reads included, may take: the list is one request and a price page each model. */
const OPENROUTER_CATALOG_READ_MS = 2 * 60_000;

/** What the studio holds of OpenRouter: the engine's entry, the reader of the prices and the adapters of the catalog's models. */
interface OpenRouterParts {
  readonly entry: EngineEntry;
  /** Reads the catalog when it is due (at most once a day and on a key change) and gives what each listed model bills, by id. */
  readonly prices: PriceReader;
  /** The adapters of the catalog's models now, the same array until the catalog changes. */
  readonly adapters: () => readonly ModelAdapter[];
}

/**
 * OpenRouter's side of the studio: its client (the API's address and `fetch` a test brings, else the real ones), the catalog kept in the
 * data folder (read here, so the models of the last read are listed at once) and the engine over them.
 */
const openRouterParts = async (
  context: Pick<EngineSetupContext, 'dataDir' | 'config' | 'liveConfig' | 'openrouter'>,
): Promise<OpenRouterParts> => {
  const folder = remoteEngineDir(context.dataDir, 'openrouter');
  const key = remoteKeyFor(context, 'openrouter');
  const client = makeOpenRouterClient({
    baseUrl: context.openrouter?.baseUrl ?? OPENROUTER_URL,
    key,
    fetch: context.openrouter?.fetch ?? fetch,
    sleep: systemSleep,
  });
  const catalog = makeOpenRouterCatalog({
    client,
    file: join(folder, 'models.json'),
    key,
    now: Date.now,
  });
  await catalog.load();
  let seen: readonly RemoteCatalogModel[] | undefined;
  let made: readonly ModelAdapter[] = [];
  return {
    entry: remoteEntry(context, 'openrouter', {
      engine: makeOpenRouterEngine({
        engineDir: folder,
        client,
        transcoder: makeImageTranscoder(),
      }),
      version: 'openrouter images',
      lock: 'openrouter.images.1',
    }),
    prices: (_provider, _endpoints, signal) =>
      catalog.prices(AbortSignal.any([signal, AbortSignal.timeout(OPENROUTER_CATALOG_READ_MS)])),
    adapters: () => {
      const models = catalog.models();
      if (models !== seen) {
        seen = models;
        made = openRouterAdapters(models);
      }
      return made;
    },
  };
};

/** The reader of prices over each provider's own: a provider with none reads no price. */
const remotePrices =
  (readers: Readonly<Partial<Record<string, PriceReader>>>): PriceReader =>
  (provider, endpoints, signal) =>
    readers[provider]?.(provider, endpoints, signal) ?? Promise.resolve(undefined);

/** The context the services on the OpenAI images wire read: the live config for each key, and the test's address and `fetch`. */
type ImagesContext = Pick<EngineSetupContext, 'dataDir' | 'config' | 'liveConfig' | 'openaiImages'>;

/** The types of the table that speak the OpenAI images wire. */
const IMAGES_TYPES = REMOTE_SERVICE_IDS.filter(
  (id) => REMOTE_PROVIDER_FACTS[id].wire === 'openai-images',
);

/**
 * The engine of one service on the OpenAI images wire: its own client (the service's address from the table, or the test's) over the
 * service's own key, in a folder of its own. It is out of use while its key is missing, like fal's.
 */
const imagesEntry = (context: ImagesContext, id: RemoteServiceId): EngineEntry => {
  const address = context.openaiImages?.baseUrl ?? REMOTE_PROVIDER_FACTS[id].address;
  if (address === undefined) {
    throw new Error(`${id} is on the OpenAI images wire and has no address in the table`);
  }
  return remoteEntry(context, id, {
    engine: makeOpenAiImagesEngine({
      provider: id,
      engineDir: remoteEngineDir(context.dataDir, id),
      client: makeOpenAiImagesClient({
        provider: id,
        baseUrl: address,
        key: remoteKeyFor(context, id),
        fetch: context.openaiImages?.fetch ?? fetch,
        sleep: systemSleep,
      }),
      transcoder: makeImageTranscoder(),
    }),
    version: 'openai images',
    lock: `${id}.images.1`,
  });
};

/**
 * Reads the prices the rows of a wire's adapters carry: they are written in the rows (a service publishes a table, not an answer to
 * ask for), so a read makes no request.
 */
const rowPricesOf =
  (adapters: () => readonly ModelAdapter[]): PriceReader =>
  (provider, endpoints) =>
    Promise.resolve(
      Object.fromEntries(
        adapters().flatMap(({ manifest: { remote } }) =>
          remote?.provider === provider &&
          remote.price !== undefined &&
          endpoints.includes(remote.endpoint)
            ? [[remote.endpoint, remote.price]]
            : [],
        ),
      ),
    );

/**
 * The engines of the connections of the general protocols, made from the live config: an engine is built on a connection's first use and
 * kept by its id, so a job in flight keeps its engine after the connection is removed (a removed connection is out of use, so no new job
 * of its models starts), and the key it was given is kept in memory for that job alone.
 */
const connectionEntries = (context: ImagesContext): (() => readonly EngineEntry[]) => {
  const held = new Map<string, EngineEntry>();
  const live = (): StudioConfig => context.liveConfig?.() ?? context.config;
  return () => {
    for (const connection of connectionsOf(live())) {
      if (!held.has(connection.id)) {
        const { id, type, address } = connection;
        let last = connection.key; // read again at every call; this one outlives the connection for the job in flight
        const key = (): string | undefined => {
          last = remoteKeyOf(live(), id) ?? last;
          return last;
        };
        held.set(
          id,
          remoteEntry(context, id, {
            engine: makeOpenAiImagesEngine({
              provider: id,
              engineDir: remoteEngineDir(context.dataDir, id),
              client: makeOpenAiImagesClient({
                provider: id,
                baseUrl: address,
                key,
                fetch: context.openaiImages?.fetch ?? fetch,
                sleep: systemSleep,
              }),
              transcoder: makeImageTranscoder(),
            }),
            version: 'openai images',
            lock: `${type}.images.1`,
          }),
        );
      }
    }
    return [...held.values()];
  };
};

/** The models picked on the connections now, made again only when a connection or its models change. */
const connectionAdapters = (context: ImagesContext): (() => readonly ModelAdapter[]) => {
  let seen = '';
  let made: readonly ModelAdapter[] = [];
  return () => {
    const connections = connectionsOf(context.liveConfig?.() ?? context.config);
    const signature = JSON.stringify(
      connections.map(({ id, address, models }) => [id, address, models]),
    );
    if (signature !== seen) {
      seen = signature;
      made = openAiCompatibleAdapters(connections);
    }
    return made;
  };
};

/** What the studio holds of every provider that runs models on its own servers. */
export interface RemoteParts {
  /** The engine entries: one per named service of the table, in its order, then one per connection of a protocol (read from the live config at each call). */
  readonly entries: () => readonly EngineEntry[];
  /** Reads the prices of every provider's models. */
  readonly prices: PriceReader;
  /** The adapters of the models a provider's own list brings now (OpenRouter's catalog, the models picked on the connections), the same array until either changes. */
  readonly adapters: () => readonly ModelAdapter[];
  /** Asks a named service whether it takes a key, before the settings store it; resolves for a service with no such check. */
  readonly checkKey: ServiceKeyCheck;
}

/** The context every provider's setup reads. */
export type RemoteContext = Pick<
  EngineSetupContext,
  | 'dataDir'
  | 'config'
  | 'liveConfig'
  | 'fal'
  | 'openrouter'
  | 'openaiImages'
  | 'bfl'
  | 'gemini'
  | 'ideogram'
  | 'runware'
  | 'replicate'
  | 'higgsfield'
>;

/** Builds the engine of each connection type of the table by its wire, with the prices of each and the catalog's adapters. */
export const remoteParts = async (context: RemoteContext): Promise<RemoteParts> => {
  const openrouter = await openRouterParts(context);
  const services = REMOTE_SERVICE_IDS.map((id) => {
    switch (REMOTE_PROVIDER_FACTS[id].wire) {
      case 'fal':
        return falEntry(context);
      case 'openrouter':
        return openrouter.entry;
      case 'openai-images':
        return imagesEntry(context, id);
      case 'bfl':
        return bflEntry(context);
      case 'gemini':
        return geminiEntry(context);
      case 'ideogram':
        return ideogramEntry(context);
      case 'runware':
        return runwareEntry(context);
      case 'replicate':
        return replicateEntry(context);
      case 'higgsfield':
        return higgsfieldEntry(context);
    }
  });
  const connections = connectionEntries(context);
  return {
    entries: () => [...services, ...connections()],
    prices: remotePrices({
      fal: falPrices(context),
      openrouter: openrouter.prices,
      ...Object.fromEntries(IMAGES_TYPES.map((id) => [id, rowPricesOf(openAiImagesAdapters)])),
      bfl: rowPricesOf(bflAdapters),
      gemini: rowPricesOf(geminiAdapters),
      ideogram: rowPricesOf(ideogramAdapters),
      runware: rowPricesOf(runwareAdapters),
      replicate: rowPricesOf(replicateAdapters),
    }),
    adapters: joinedAdapters(openrouter.adapters, connectionAdapters(context)),
    checkKey: checkKeyOf(context),
  };
};

/**
 * The registry of the engines over a base list and the remote ones: both are read at each call, so a connection made or removed shows
 * at once to the scheduler and the jobs.
 */
export const registryOver = (
  base: () => readonly EngineEntry[],
  remote: Pick<RemoteParts, 'entries'>,
): EngineRegistry => {
  const all = (): readonly EngineEntry[] => [...base(), ...remote.entries()];
  return { get: (kind) => all().find((entry) => entry.engine.kind === kind), all };
};
