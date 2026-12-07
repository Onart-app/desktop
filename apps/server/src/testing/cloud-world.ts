/**
 * The world of the tests of a remote model: a studio over the real fal engine and the real adapter rows, talking to the
 * fake fal server, with the fake ComfyUI and the stub beside them (a local model next to a remote one). The key is stored in
 * `config.json` before the studio starts unless a test asks for none; a restart on the same data dir is `restart`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeAdapterRegistry } from '@onart/core';
import {
  startFakeBfl,
  startFakeFal,
  startFakeGemini,
  startFakeHiggsfield,
  startFakeIdeogram,
  startFakeOpenAiImages,
  startFakeOpenRouter,
  startFakeReplicate,
  startFakeRunware,
} from '@onart/infra/testing';
import { stubAdapter } from '@onart/stub';

import { withRemote } from '../adapters.ts';
import { registryOver, remoteParts } from '../remote-engines.ts';
import { fakeEngines, sandboxThread, worldHolder } from './studio-world.ts';
import { noGpu } from './no-gpu.ts';

import type {
  FakeBfl,
  FakeBflOptions,
  FakeFal,
  FakeFalOptions,
  FakeGemini,
  FakeGeminiOptions,
  FakeHiggsfield,
  FakeHiggsfieldOptions,
  FakeIdeogram,
  FakeIdeogramOptions,
  FakeOpenAiImages,
  FakeOpenAiImagesOptions,
  FakeOpenRouter,
  FakeOpenRouterOptions,
  FakeReplicate,
  FakeReplicateOptions,
  FakeRunware,
  FakeRunwareOptions,
} from '@onart/infra/testing';
import type { EngineSetupFactory } from '../engines.ts';
import type { Client, StartedStudio } from './studio-world.ts';

const holder = worldHolder({ prefix: 'cloud' });

/** Registers the hooks of a test file (call once at its top). */
export const useCloudWorld = (): void => {
  holder.use();
};

/** What a test of a remote model starts. */
export interface CloudOptions {
  /** How the fake fal answers (default: it draws). */
  readonly fal?: FakeFalOptions;
  /** Whether the user's key is stored in `config.json` at the start (default: yes). */
  readonly key?: boolean;
  /** Whether the stored `cloud` section also holds the list of switched-off providers an older file had (default: no). */
  readonly legacyOff?: boolean;
  /** How the fake OpenRouter answers (default: it lists its default models and draws). */
  readonly openrouter?: FakeOpenRouterOptions;
  /** Whether OpenRouter's key is stored in `config.json` at the start (default: no, so fal's tests see fal's model alone). */
  readonly openrouterKey?: boolean;
  /** How the fake service on the OpenAI images wire answers (default: it draws). */
  readonly images?: FakeOpenAiImagesOptions;
  /** The connection types whose key is stored in `config.json` at the start (default: none); each is stored with the fake's key. */
  readonly imagesKeys?: readonly ('openai' | 'together' | 'recraft')[];
  /** How the fake Black Forest Labs answers (default: it draws). */
  readonly bfl?: FakeBflOptions;
  /** Whether Black Forest Labs' key is stored in `config.json` at the start (default: no). */
  readonly bflKey?: boolean;
  /** How the fake Google Gemini answers (default: it draws). */
  readonly gemini?: FakeGeminiOptions;
  /** Whether Google Gemini's key is stored in `config.json` at the start (default: no). */
  readonly geminiKey?: boolean;
  /** How the fake Ideogram answers (default: it quotes six cents and draws). */
  readonly ideogram?: FakeIdeogramOptions;
  /** Whether Ideogram's key is stored in `config.json` at the start (default: no). */
  readonly ideogramKey?: boolean;
  /** How the fake Runware answers (default: it draws). */
  readonly runware?: FakeRunwareOptions;
  /** Whether Runware's key is stored in `config.json` at the start (default: no). */
  readonly runwareKey?: boolean;
  /** How the fake Replicate answers (default: it draws in the answer to the POST). */
  readonly replicate?: FakeReplicateOptions;
  /** Whether Replicate's token is stored in `config.json` at the start (default: no). */
  readonly replicateKey?: boolean;
  /** How the fake Higgsfield answers (default: it quotes 0.094 and draws). */
  readonly higgsfield?: FakeHiggsfieldOptions;
  /** Whether Higgsfield's key is stored in `config.json` at the start (default: no). */
  readonly higgsfieldKey?: boolean;
  /** The monthly spend limit stored in `config.json` at the start (default: none). */
  readonly spendLimit?: number;
}

/** The fakes whose key is stored at the start when the option `<id>Key` is on. */
const KEYED_FAKES = [
  'openrouter',
  'bfl',
  'gemini',
  'ideogram',
  'runware',
  'replicate',
  'higgsfield',
] as const;

/** A started cloud studio. */
export interface CloudStudio extends StartedStudio {
  readonly fal: FakeFal;
  readonly openrouter: FakeOpenRouter;
  readonly images: FakeOpenAiImages;
  readonly bfl: FakeBfl;
  readonly gemini: FakeGemini;
  readonly ideogram: FakeIdeogram;
  readonly runware: FakeRunware;
  readonly replicate: FakeReplicate;
  readonly higgsfield: FakeHiggsfield;
  readonly dataDir: string;
  /** Stops every studio and starts one again on the same data dir and the same fake fal: a restart. */
  restart(): Promise<StartedStudio>;
}

/** The real fal and OpenRouter engines beside the fake ones, over the fake servers. */
const enginesOver = (
  fakes: Pick<
    CloudStudio,
    | 'fal'
    | 'openrouter'
    | 'images'
    | 'bfl'
    | 'gemini'
    | 'ideogram'
    | 'runware'
    | 'replicate'
    | 'higgsfield'
  >,
): EngineSetupFactory => {
  return async (context) => {
    const base = await fakeEngines(context);
    const parts = await remoteParts({
      ...context,
      fal: { baseUrl: fakes.fal.baseUrl },
      openrouter: { baseUrl: fakes.openrouter.baseUrl },
      openaiImages: { baseUrl: fakes.images.baseUrl },
      bfl: { baseUrl: fakes.bfl.baseUrl },
      gemini: { baseUrl: fakes.gemini.baseUrl },
      ideogram: { baseUrl: fakes.ideogram.baseUrl },
      runware: { baseUrl: fakes.runware.baseUrl },
      replicate: { baseUrl: fakes.replicate.baseUrl },
      higgsfield: { baseUrl: fakes.higgsfield.baseUrl },
    });
    return {
      ...base,
      prices: parts.prices,
      keyCheck: parts.checkKey,
      remoteAdapters: parts.adapters,
      registry: registryOver(() => base.registry.all(), parts),
    };
  };
};

/** Starts a studio over the fake fal and the fake OpenRouter; the project and the thread of a request are the sandbox's. */
export const startCloud = async (options: CloudOptions = {}): Promise<CloudStudio> => {
  const kit = holder.get();
  const fal = await startFakeFal(options.fal);
  kit.keep({ stop: () => fal.close() });
  const openrouter = await startFakeOpenRouter(options.openrouter);
  kit.keep({ stop: () => openrouter.close() });
  const images = await startFakeOpenAiImages({
    keys: ['openai-images-test-key'],
    ...options.images,
  });
  kit.keep({ stop: () => images.close() });
  const bfl = await startFakeBfl(options.bfl);
  kit.keep({ stop: () => bfl.close() });
  const gemini = await startFakeGemini(options.gemini);
  kit.keep({ stop: () => gemini.close() });
  const ideogram = await startFakeIdeogram(options.ideogram);
  kit.keep({ stop: () => ideogram.close() });
  const runware = await startFakeRunware(options.runware);
  kit.keep({ stop: () => runware.close() });
  const replicate = await startFakeReplicate(options.replicate);
  kit.keep({ stop: () => replicate.close() });
  const higgsfield = await startFakeHiggsfield(options.higgsfield);
  kit.keep({ stop: () => higgsfield.close() });
  const dataDir = join(kit.base(), 'data');
  mkdirSync(dataDir, { recursive: true });
  const fakes = { openrouter, bfl, gemini, ideogram, runware, replicate, higgsfield };
  const cloud = {
    ...(options.key === false ? {} : { fal: fal.key }),
    ...Object.fromEntries((options.imagesKeys ?? []).map((id) => [id, images.key])),
    ...Object.fromEntries(
      KEYED_FAKES.filter((id) => options[`${id}Key`] === true).map((id) => [id, fakes[id].key]),
    ),
    ...(options.spendLimit === undefined ? {} : { limit: options.spendLimit }),
    ...(options.legacyOff === true ? { off: ['fal'] } : {}),
  };
  if (Object.keys(cloud).length > 0) {
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ cloud }));
  }
  const start = (): Promise<StartedStudio> =>
    kit.start({
      dataDir,
      options: {
        engines: enginesOver({
          fal,
          openrouter,
          images,
          bfl,
          gemini,
          ideogram,
          runware,
          replicate,
          higgsfield,
        }),
        adapters: withRemote(makeAdapterRegistry([stubAdapter])),
        gpu: noGpu,
      },
    });
  return {
    ...(await start()),
    fal,
    openrouter,
    images,
    bfl,
    gemini,
    ideogram,
    runware,
    replicate,
    higgsfield,
    dataDir,
    restart: async () => {
      await kit.stopStudios();
      return start();
    },
  };
};

/** The request of one frame of an OpenRouter model (by its studio id) in the sandbox. */
export const openRouterRequest = async (client: Client, model: string, seed = 7) => ({
  ...(await remoteRequest(client, seed)),
  model,
});

/** The request of one remote frame in the sandbox (`seed` becomes the job's seed). */
export const remoteRequest = async (client: Client, seed = 7) => {
  const { project, thread } = await sandboxThread(client, 'cloud');
  return {
    projectId: project.id,
    threadId: thread.id,
    model: 'fal-flux-1-dev',
    mode: 't2i',
    prompt: 'a yellow coin',
    seeds: [seed],
  };
};
