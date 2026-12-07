/**
 * The engines of the services that answer one call a frame with their own key header (Black Forest Labs, Google Gemini, Ideogram and
 * Runware and Replicate), and the check each makes of a key before it is stored: built from the studio's engine context, where the live config gives
 * each key and a test brings the address and `fetch`. `remoteEntry` is the entry every provider's engine is registered by.
 */
import { join } from 'node:path';

import { DOOR_REFUSAL, REMOTE_PROVIDER_FACTS, REMOTE_SERVICE_IDS } from '@onart/contracts';
import {
  BFL_URL,
  GEMINI_URL,
  HIGGSFIELD_URL,
  IDEOGRAM_URL,
  makeBflClient,
  makeBflEngine,
  makeGeminiClient,
  makeGeminiEngine,
  makeHiggsfieldClient,
  makeHiggsfieldEngine,
  makeIdeogramClient,
  makeIdeogramEngine,
  makeImageTranscoder,
  makeReplicateClient,
  makeReplicateEngine,
  makeRunwareClient,
  makeRunwareEngine,
  REPLICATE_URL,
  RUNWARE_URL,
  systemSleep,
} from '@onart/infra';

import { connectionsOf, remoteKeyOf } from './settings-cloud.ts';

import type { ServiceKeyCheck } from './cloud-check.ts';
import type { StudioConfig } from './config.ts';
import type { EngineSetupContext } from './engines.ts';
import type { Engine, EngineEntry } from '@onart/core';
import type {
  BflClient,
  GeminiClient,
  HiggsfieldClient,
  IdeogramClient,
  ReplicateClient,
  RunwareClient,
} from '@onart/infra';

/**
 * The folder of one provider's engine inside the data folder, `<data>\<provider id>`: the pictures it fetches wait in `output\onart\`
 * there until a frame takes them. The one place the name is made, so the start sweep finds every engine's leftovers.
 */
export const remoteEngineDir = (dataDir: string, provider: string): string =>
  join(dataDir, provider);

/** The engine folder of every provider the config now names: each named service and each connection of a general protocol. */
export const remoteEngineDirs = (config: StudioConfig): readonly string[] =>
  [...REMOTE_SERVICE_IDS, ...connectionsOf(config).map(({ id }) => id)].map((id) =>
    remoteEngineDir(config.dataDir, id),
  );

/** The key of a provider now in force, read at every call: a change is live. */
export const remoteKeyFor =
  (context: Pick<EngineSetupContext, 'config' | 'liveConfig'>, provider: string) =>
  (): string | undefined =>
    remoteKeyOf(context.liveConfig?.() ?? context.config, provider);

/**
 * The entry of an engine of a provider's models: no process, no GPU, always registered. It is out of use (`suspended`, reason
 * `provider-key-missing`) exactly while no key is stored, read from the live config at every use, so storing or forgetting the key
 * takes effect at once. `lock` is the provider's API version: it joins the adapter version in every frame's key.
 */
export const remoteEntry = (
  context: Pick<EngineSetupContext, 'config' | 'liveConfig'>,
  provider: string,
  built: { readonly engine: Engine; readonly version: string; readonly lock: string },
): EngineEntry => {
  const key = remoteKeyFor(context, provider);
  return {
    ...built,
    usesGpu: false,
    get suspended() {
      return key() === undefined
        ? `${provider} has no key: the user stores it in the settings (the cloud section)`
        : undefined;
    },
    get suspendedReason() {
      return key() === undefined ? DOOR_REFUSAL.providerKeyMissing : undefined;
    },
  };
};

/** The context Black Forest Labs' engine and key check read: the live config for the key, and the test's address and `fetch`. */
type BflContext = Pick<EngineSetupContext, 'dataDir' | 'config' | 'liveConfig' | 'bfl'>;

/** Black Forest Labs' client over `key`: the API's address and `fetch` a test brings, else the real ones. */
const bflClientOf = (context: BflContext, key: () => string | undefined): BflClient =>
  makeBflClient({
    baseUrl: context.bfl?.baseUrl ?? BFL_URL,
    key,
    fetch: context.bfl?.fetch ?? fetch,
    sleep: systemSleep,
    now: Date.now,
  });

/** The engine of the models that run on Black Forest Labs' servers: one POST a frame, the result polled until the sample is ready. */
export const bflEntry = (context: BflContext): EngineEntry =>
  remoteEntry(context, 'bfl', {
    engine: makeBflEngine({
      engineDir: remoteEngineDir(context.dataDir, 'bfl'),
      client: bflClientOf(context, remoteKeyFor(context, 'bfl')),
      transcoder: makeImageTranscoder(),
    }),
    version: 'bfl images',
    lock: 'bfl.images.1',
  });

/** The context Google Gemini's engine and key check read: the live config for the key, and the test's address and `fetch`. */
type GeminiContext = Pick<EngineSetupContext, 'dataDir' | 'config' | 'liveConfig' | 'gemini'>;

/** Google Gemini's client over `key`: the API's address and `fetch` a test brings, else the real ones. */
const geminiClientOf = (context: GeminiContext, key: () => string | undefined): GeminiClient =>
  makeGeminiClient({
    baseUrl: context.gemini?.baseUrl ?? GEMINI_URL,
    key,
    fetch: context.gemini?.fetch ?? fetch,
  });

/** The engine of the models that run on Google's servers: one `generateContent` POST a frame, the picture inline in the answer. */
export const geminiEntry = (context: GeminiContext): EngineEntry =>
  remoteEntry(context, 'gemini', {
    engine: makeGeminiEngine({
      engineDir: remoteEngineDir(context.dataDir, 'gemini'),
      client: geminiClientOf(context, remoteKeyFor(context, 'gemini')),
      transcoder: makeImageTranscoder(),
    }),
    version: 'gemini images',
    lock: 'gemini.images.1',
  });

/** The context Ideogram's engine and key check read: the live config for the key, and the test's address and `fetch`. */
type IdeogramContext = Pick<EngineSetupContext, 'dataDir' | 'config' | 'liveConfig' | 'ideogram'>;

/** Ideogram's client over `key`: the API's address and `fetch` a test brings, else the real ones. */
const ideogramClientOf = (
  context: IdeogramContext,
  key: () => string | undefined,
): IdeogramClient =>
  makeIdeogramClient({
    baseUrl: context.ideogram?.baseUrl ?? IDEOGRAM_URL,
    key,
    fetch: context.ideogram?.fetch ?? fetch,
    sleep: systemSleep,
    now: Date.now,
  });

/** The engine of the models that run on Ideogram's servers: the price quoted, one POST a frame, the generation read until it is completed. */
export const ideogramEntry = (context: IdeogramContext): EngineEntry =>
  remoteEntry(context, 'ideogram', {
    engine: makeIdeogramEngine({
      engineDir: remoteEngineDir(context.dataDir, 'ideogram'),
      client: ideogramClientOf(context, remoteKeyFor(context, 'ideogram')),
      transcoder: makeImageTranscoder(),
    }),
    version: 'ideogram images',
    lock: 'ideogram.images.1',
  });

/** The context Runware's engine and key check read: the live config for the key, and the test's address and `fetch`. */
type RunwareContext = Pick<EngineSetupContext, 'dataDir' | 'config' | 'liveConfig' | 'runware'>;

/** Runware's client over `key`: the API's address and `fetch` a test brings, else the real ones. */
const runwareClientOf = (context: RunwareContext, key: () => string | undefined): RunwareClient =>
  makeRunwareClient({
    baseUrl: context.runware?.baseUrl ?? RUNWARE_URL,
    key,
    fetch: context.runware?.fetch ?? fetch,
    sleep: systemSleep,
  });

/** The engine of the models that run on Runware's servers: one task POST a frame, the picture's address in its answer. */
export const runwareEntry = (context: RunwareContext): EngineEntry =>
  remoteEntry(context, 'runware', {
    engine: makeRunwareEngine({
      engineDir: remoteEngineDir(context.dataDir, 'runware'),
      client: runwareClientOf(context, remoteKeyFor(context, 'runware')),
      transcoder: makeImageTranscoder(),
    }),
    version: 'runware images',
    lock: 'runware.images.1',
  });

/** The context Replicate's engine and key check read: the live config for the token, and the test's address and `fetch`. */
type ReplicateContext = Pick<EngineSetupContext, 'dataDir' | 'config' | 'liveConfig' | 'replicate'>;

/** Replicate's client over `key`: the API's address and `fetch` a test brings, else the real ones. */
const replicateClientOf = (
  context: ReplicateContext,
  key: () => string | undefined,
): ReplicateClient =>
  makeReplicateClient({
    baseUrl: context.replicate?.baseUrl ?? REPLICATE_URL,
    key,
    fetch: context.replicate?.fetch ?? fetch,
    sleep: systemSleep,
    now: Date.now,
  });

/** The engine of the models that run on Replicate's servers: one prediction POST a frame, read until it ends when it did not within the POST. */
export const replicateEntry = (context: ReplicateContext): EngineEntry =>
  remoteEntry(context, 'replicate', {
    engine: makeReplicateEngine({
      engineDir: remoteEngineDir(context.dataDir, 'replicate'),
      client: replicateClientOf(context, remoteKeyFor(context, 'replicate')),
      transcoder: makeImageTranscoder(),
    }),
    version: 'replicate images',
    lock: 'replicate.images.1',
  });

/** The context Higgsfield's engine and key check read: the live config for the key, and the test's address and `fetch`. */
type HiggsfieldContext = Pick<
  EngineSetupContext,
  'dataDir' | 'config' | 'liveConfig' | 'higgsfield'
>;

/** Higgsfield's client over `key` (`<Key ID>:<secret>`): the API's address and `fetch` a test brings, else the real ones. */
const higgsfieldClientOf = (
  context: HiggsfieldContext,
  key: () => string | undefined,
): HiggsfieldClient =>
  makeHiggsfieldClient({
    baseUrl: context.higgsfield?.baseUrl ?? HIGGSFIELD_URL,
    key,
    fetch: context.higgsfield?.fetch ?? fetch,
    sleep: systemSleep,
    now: Date.now,
  });

/** The engine of the models that run on Higgsfield's servers: the price quoted, one POST a frame, the request read until it ends. */
export const higgsfieldEntry = (context: HiggsfieldContext): EngineEntry =>
  remoteEntry(context, 'higgsfield', {
    engine: makeHiggsfieldEngine({
      engineDir: remoteEngineDir(context.dataDir, 'higgsfield'),
      client: higgsfieldClientOf(context, remoteKeyFor(context, 'higgsfield')),
      transcoder: makeImageTranscoder(),
    }),
    version: 'higgsfield images',
    lock: 'higgsfield.images.1',
  });

/**
 * Asks a service about a key before it is stored, by the wire the service speaks: Black Forest Labs' account answers its credits to a key
 * it accepts, Google's list of models answers one, Ideogram's price quote answers one, Runware's `authentication` task answers one,
 * Replicate's account answers one, Higgsfield's price quote answers one, and each refuses any other (`PROVIDER_FAILED` `auth`). A wire with no such call stores a key as typed.
 */
export const checkKeyOf =
  (
    context: BflContext &
      GeminiContext &
      IdeogramContext &
      RunwareContext &
      ReplicateContext &
      HiggsfieldContext,
  ): ServiceKeyCheck =>
  async (id, key, signal) => {
    switch (REMOTE_PROVIDER_FACTS[id].wire) {
      case 'bfl':
        await bflClientOf(context, () => key).credits(signal);
        break;
      case 'gemini':
        await geminiClientOf(context, () => key).check(signal);
        break;
      case 'ideogram':
        await ideogramClientOf(context, () => key).check(signal);
        break;
      case 'runware':
        await runwareClientOf(context, () => key).check(signal);
        break;
      case 'replicate':
        await replicateClientOf(context, () => key).check(signal);
        break;
      case 'higgsfield':
        await higgsfieldClientOf(context, () => key).check(signal);
        break;
      default:
        break;
    }
  };
