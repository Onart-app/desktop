/**
 * The `cloud` scene and its presets: a PC with no engine and no video card whose only model is fal's, over the world's
 * fake fal server. The scene stores the key (so the row is listed and a frame can be drawn); the presets take the key away, put it
 * back and make the fake fail as a provider fails or hold its answer.
 */
import { PROVIDER_FAILURE_REASONS } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { startFakeFal, startFakeOpenAiImages, startFakeOpenRouter } from '@onart/infra/testing';
import { ORPCError, safe } from '@orpc/client';

import { sandboxOf, submitTurn, webClient } from './scene-kit.ts';

import type {
  FakeFal,
  FakeFalBehavior,
  FakeFalPrices,
  FakeOpenAiImages,
  FakeOpenAiImagesBehavior,
  FakeOpenRouter,
} from '@onart/infra/testing';
import type { Client } from '../studio-world.ts';
import type { Switches } from './fake-network.ts';
import type { Preset } from './presets.ts';
import type { World } from './world.ts';

/** The key the world's fake fal accepts. */
const WORLD_FAL_KEY = 'fal-world-key';

/** The key the world's fake OpenRouter accepts. */
const WORLD_OPENROUTER_KEY = 'openrouter-world-key';

/** The keys the world's fake service on the OpenAI images wire accepts, one per connection type that speaks it. */
const WORLD_IMAGES_KEYS = {
  openai: 'openai-world-key',
  together: 'together-world-key',
  recraft: 'recraft-world-key',
} as const;

/** A key the fake service on the OpenAI images wire refuses. */
const WRONG_IMAGES_KEY = 'openai-world-wrong-key';

/** The key the world's fake accepts for a connection of the general OpenAI-compatible protocol, and the 42 models it lists. */
const WORLD_COMPATIBLE_KEY = 'compatible-world-key';
const WORLD_COMPATIBLE_MODELS = Array.from(
  { length: 42 },
  (_, index) => `model-${String(index + 1)}`,
);

/** An address nothing listens at (a loopback port the studio never serves on): the check of a service that cannot be reached. */
const DEAD_ADDRESS = 'http://127.0.0.1:1/v1';

/** Tries to connect and answers what the studio said: the connection's id, or why nothing was stored. */
const connectOutcome = async (
  world: World,
  address: string,
  key: string,
  models: string[],
): Promise<Record<string, unknown>> => {
  const client = webClient(world);
  const { error } = await safe(
    client.settings.set({
      cloud: { connect: { type: 'openai-compatible', address, key, models } },
    }),
  );
  const connections = (await client.settings.get()).cloud?.connections ?? [];
  return {
    stored: error === null,
    connections: connections.map((one) => one.id),
    ...(error instanceof ORPCError ? { reason: (error.data as { reason?: string }).reason } : {}),
  };
};

/** `cloud`: no local engine (every local door refuses `engine-missing`), no card, fal's key stored and the user's switch for agents on (the agent that runs `onart` may spend): the fal row is listed. */
export const cloudScene = async (world: World): Promise<void> => {
  world.switches.engineMissing = true;
  await webClient(world).settings.set({
    cloud: { keys: { fal: WORLD_FAL_KEY }, agentsMaySpend: true },
  });
};

/** What the fake answers for each failure a preset can play: the reasons that need no clock (a deadline, a restart) are not here. */
const FAILURES: Readonly<Record<string, FakeFalBehavior>> = {
  auth: { kind: 'auth' },
  balance: { kind: 'balance' },
  'rate-limit': { kind: 'rate-limit' },
  refused: { kind: 'refused' },
  unreachable: { kind: 'unreachable' },
  other: { kind: 'other' },
};

/** The failure a query names (`?reason=`, default `balance`), or a refusal. */
const failureOf = (query: URLSearchParams): FakeFalBehavior => {
  const reason = query.get('reason') ?? 'balance';
  const behavior = FAILURES[reason];
  if (behavior === undefined) {
    throw new Error(
      `?reason= must be one of ${Object.keys(FAILURES).join(', ')} (of ${PROVIDER_FAILURE_REASONS.join(', ')}, a deadline and a restart need a clock)`,
    );
  }
  return behavior;
};

/** The monthly limit the money presets set when they are not asked for one: room for one frame at the world's price. */
const WORLD_LIMIT = 0.03;

/** What the world's fake fal charges: flux/dev at 0.025 a megapixel, so a bigger frame costs more units. */
const WORLD_PRICES: FakeFalPrices = {
  'fal-ai/flux/dev': { unitPrice: 0.025, unit: 'megapixels' },
};

/** The key the price-unknown preset stores: the fake fal refuses it (401), so no price can be read. */
const WRONG_KEY = 'fal-world-wrong-key';

/** The scenes that end fal's connection: the key is cleared, so its row leaves `models.list`. */
const forgetFalKey = async (world: World): Promise<{ falSet: false }> => {
  await webClient(world).settings.set({ cloud: { keys: { fal: '' } } });
  return { falSet: false };
};

/** The limit a preset's `?usd=` names (a positive number, or `none` for no limit); {@link WORLD_LIMIT} when absent. */
const limitOf = (query: URLSearchParams): number | null => {
  const asked = query.get('usd');
  if (asked === null) {
    return WORLD_LIMIT;
  }
  const value = Number(asked);
  if (asked === 'none') {
    return null;
  }
  if (!(value > 0)) {
    throw new Error('?usd= must be a positive number of dollars, or none');
  }
  return value;
};

/** Waits until `models.list` shows a price on the fal row (the price is read in the background once a key stands). */
const priceShown = (client: Client): Promise<void> =>
  waitFor(
    async () => (await client.models.list()).some((model) => model.remote?.price !== undefined),
    'the price on the fal row',
  );

/** What the fake service on the OpenAI images wire answers for each failure a preset can play. */
const IMAGES_FAILURES: Readonly<Record<string, FakeOpenAiImagesBehavior>> = {
  auth: { kind: 'status', status: 401 },
  balance: { kind: 'status', status: 429, code: 'insufficient_quota' },
  'rate-limit': { kind: 'status', status: 429 },
  refused: { kind: 'status', status: 400, code: 'content_policy_violation' },
  unreachable: { kind: 'status', status: 503 },
  other: { kind: 'status', status: 500 },
};

/** The failure a query names (`?reason=`, default `balance`) for the fake service on the OpenAI images wire, or a refusal. */
const imagesFailureOf = (query: URLSearchParams): FakeOpenAiImagesBehavior => {
  const behavior = IMAGES_FAILURES[query.get('reason') ?? 'balance'];
  if (behavior === undefined) {
    throw new Error(`?reason= must be one of ${Object.keys(IMAGES_FAILURES).join(', ')}`);
  }
  return behavior;
};

/** Waits until `models.list` shows a model of each of the three connection types that speak the OpenAI images wire. */
const imagesListed = (client: Client): Promise<void> =>
  waitFor(async () => {
    const types = new Set((await client.models.list()).map((model) => model.remote?.type));
    return Object.keys(WORLD_IMAGES_KEYS).every((type) => types.has(type));
  }, 'the models of OpenAI, Together and Recraft');

/** The cloud presets by name. */
export const CLOUD_PRESETS: Readonly<Record<string, Preset>> = {
  'cloud/images': {
    about:
      'stores the keys of OpenAI, Together AI and Recraft (the fake’s): their models are listed in `models.list` with their logos and, where the service publishes one, a price; `cloud/images-forget` takes the keys away',
    run: async (world) => {
      const client = webClient(world);
      await client.settings.set({ cloud: { keys: WORLD_IMAGES_KEYS } });
      await imagesListed(client);
      return { imagesSet: true };
    },
  },
  'cloud/images-forget': {
    about:
      'forgets the keys of OpenAI, Together AI and Recraft: their models leave `models.list` and a request naming one is refused `provider-key-missing`',
    run: async (world) => {
      await webClient(world).settings.set({
        cloud: { keys: { openai: '', together: '', recraft: '' } },
      });
      return { imagesSet: false };
    },
  },
  'cloud/images-wrong-key': {
    about:
      'stores a key for OpenAI the fake refuses: its models are listed, and a frame of one fails `PROVIDER_FAILED` `auth` with one call in the fake’s log; `cloud/images` stores the right keys again',
    run: async (world) => {
      await webClient(world).settings.set({ cloud: { keys: { openai: WRONG_IMAGES_KEY } } });
      return { openaiKey: 'refused' };
    },
  },
  'cloud/images-fail': {
    about:
      'the fake service on the OpenAI images wire fails the next calls as a provider does (`?reason=auth|balance|rate-limit|refused|unreachable|other`, default balance): a failed frame with `PROVIDER_FAILED` and one POST in the fake’s log; `cloud/images-ok` ends it',
    run: (world, query) => {
      world.switches.imagesBehavior = imagesFailureOf(query);
      return Promise.resolve({ imagesBehavior: world.switches.imagesBehavior });
    },
  },
  'cloud/images-ok': {
    about: 'the fake service on the OpenAI images wire draws again',
    run: (world) => {
      world.switches.imagesBehavior = { kind: 'ok' };
      return Promise.resolve({ imagesBehavior: world.switches.imagesBehavior });
    },
  },
  'cloud/compatible': {
    about:
      'connects a service of the general OpenAI-compatible protocol (the fake’s address and key): it lists 42 models, three of them are picked and stand in `models.list` under the connection’s host; `cloud/compatible-forget` removes the connection',
    run: async (world) => {
      world.switches.imagesListed = true;
      const picked = WORLD_COMPATIBLE_MODELS.slice(0, 3);
      return connectOutcome(world, world.openaiImages.baseUrl, WORLD_COMPATIBLE_KEY, picked);
    },
  },
  'cloud/compatible-no-list': {
    about:
      'the fake service has no list of models (`GET /models` answers 404) and a connection to it is stored with no model, to be named by hand',
    run: (world) => {
      world.switches.imagesListed = false;
      return connectOutcome(world, world.openaiImages.baseUrl, WORLD_COMPATIBLE_KEY, []);
    },
  },
  'cloud/compatible-refused': {
    about:
      'tries to connect with a key the fake refuses: nothing is stored and the reason is `auth` («Ключ не підійшов»)',
    run: (world) => {
      world.switches.imagesListed = true;
      return connectOutcome(world, world.openaiImages.baseUrl, WRONG_IMAGES_KEY, []);
    },
  },
  'cloud/compatible-unreachable': {
    about:
      'tries to connect to an address nothing answers at: nothing is stored and the reason is `unreachable`',
    run: (world) => connectOutcome(world, DEAD_ADDRESS, WORLD_COMPATIBLE_KEY, []),
  },
  'cloud/compatible-forget': {
    about:
      'removes every connection of the general OpenAI-compatible protocol with its key: its models leave `models.list`',
    run: async (world) => {
      const client = webClient(world);
      for (const one of (await client.settings.get()).cloud?.connections ?? []) {
        await client.settings.set({ cloud: { disconnect: one.id } });
      }
      return { connections: [] };
    },
  },
  'cloud/limit': {
    about:
      'sets the monthly spending limit (`?usd=` dollars, default 0.03: room for one frame at the world’s price; `none` takes it away): a request past what is left is refused `spend-limit` and stores nothing, and of two frames queued the second fails `spend-limit` unsent',
    run: async (world, query) => {
      const limit = limitOf(query);
      await webClient(world).settings.set({ cloud: { limit } });
      return { limit };
    },
  },
  'cloud/limit-reached': {
    about:
      'sets the limit (`?usd=`, default 0.03) and makes one frame of it, so this month’s spending leaves less than a frame costs: the generate button and the «Модель» menu show the limit reached',
    run: async (world, query) => {
      const client = webClient(world);
      await client.settings.set({ cloud: { limit: limitOf(query) } });
      await priceShown(client);
      const project = await sandboxOf(client);
      const thread = await client.threads.ensure({ projectId: project.id, slug: 'cloud-spend' });
      await submitTurn(world, {
        projectId: project.id,
        threadId: thread.id,
        model: 'fal-flux-1-dev',
        mode: 't2i',
        prompt: 'a coin that takes the month’s room',
        seeds: [7],
        force: true,
      });
      const { spent, left } = (await client.settings.get()).cloud ?? {};
      return { spent, left };
    },
  },
  'cloud/price-unknown': {
    about:
      'stores a key the fake fal refuses and sets the limit (`?usd=`, default 0.03): the price cannot be read, so the row shows none and a request is refused `price-unknown` while the limit stands; `cloud/key` stores the right key again',
    run: async (world, query) => {
      await webClient(world).settings.set({
        cloud: { keys: { fal: WRONG_KEY }, limit: limitOf(query) },
      });
      return { falSet: true, priceKnown: false };
    },
  },
  'cloud/no-key': {
    about:
      'forgets fal’s key: the fal row leaves `models.list` and a request naming it is refused `provider-key-missing`',
    run: forgetFalKey,
  },
  'cloud/key': {
    about: 'stores fal’s key again: the row is listed',
    run: async (world) => {
      await webClient(world).settings.set({ cloud: { keys: { fal: WORLD_FAL_KEY } } });
      return { falSet: true };
    },
  },
  'cloud/openrouter': {
    about:
      'stores OpenRouter’s key (the fake’s) and waits until its catalog is read: the fake’s per-picture and per-megapixel models are listed in `models.list` with their controls and prices, its per-token model is not; `cloud/openrouter-forget` takes the key away',
    run: async (world) => {
      const client = webClient(world);
      await client.settings.set({ cloud: { keys: { openrouter: WORLD_OPENROUTER_KEY } } });
      await waitFor(
        async () =>
          (await client.models.list()).some((model) => model.remote?.provider === 'openrouter'),
        'the OpenRouter models',
      );
      return { openrouterSet: true };
    },
  },
  'cloud/openrouter-forget': {
    about:
      'forgets OpenRouter’s key: its models leave `models.list` and a request naming one is refused `provider-key-missing`',
    run: async (world) => {
      await webClient(world).settings.set({ cloud: { keys: { openrouter: '' } } });
      return { openrouterSet: false };
    },
  },
  'cloud/forget': {
    about:
      'forgets fal’s key, which ends the connection: the fal row leaves `models.list`, a frame of it waiting ends with no call to the fake (`cloud/key` stores the key again)',
    run: forgetFalKey,
  },
  'cloud/agents': {
    about:
      'the user’s switch that lets an agent spend (`?off=1` turns it off, the default is on): with it off, an agent’s request for the fal row is refused `agent-cannot-spend` and stores nothing',
    run: async (world, query) => {
      const agentsMaySpend = query.get('off') !== '1';
      await webClient(world).settings.set({ cloud: { agentsMaySpend } });
      return { agentsMaySpend };
    },
  },
  'cloud/fail': {
    about:
      'the fake fal fails the next calls as a provider does (`?reason=auth|balance|rate-limit|refused|unreachable|other`, default balance): a failed frame with `PROVIDER_FAILED` and one submit in the fake’s log; `cloud/ok` ends it',
    run: (world, query) => {
      world.switches.falBehavior = failureOf(query);
      return Promise.resolve({ falBehavior: world.switches.falBehavior });
    },
  },
  'cloud/slow': {
    about:
      'the fake fal holds the next requests in progress until `cloud/ok`: a cancel, a pause or a restart can be tried on a running remote job',
    run: (world) => {
      world.switches.falBehavior = { kind: 'hold' };
      return Promise.resolve({ falBehavior: world.switches.falBehavior });
    },
  },
  'cloud/ok': {
    about: 'the fake fal answers again, and lets the requests `cloud/slow` held complete',
    run: (world: World) => {
      world.switches.falBehavior = { kind: 'ok' };
      world.fal.release();
      return Promise.resolve({ falBehavior: world.switches.falBehavior });
    },
  },
};

/** The world's fake OpenRouter: it accepts {@link WORLD_OPENROUTER_KEY} and lists the fake's default models. */
export const startWorldOpenRouter = (): Promise<FakeOpenRouter> =>
  startFakeOpenRouter({ key: WORLD_OPENROUTER_KEY });

/** The world's fake service on the OpenAI images wire: it accepts {@link WORLD_IMAGES_KEYS} and {@link WORLD_COMPATIBLE_KEY}, lists 42 models (or none, as `switches.imagesListed` says) and answers as `switches.imagesBehavior` says, read at each call. */
export const startWorldOpenAiImages = (switches: Switches): Promise<FakeOpenAiImages> =>
  startFakeOpenAiImages({
    keys: [...Object.values(WORLD_IMAGES_KEYS), WORLD_COMPATIBLE_KEY],
    behave: () => switches.imagesBehavior,
    models: () => (switches.imagesListed ? WORLD_COMPATIBLE_MODELS : null),
  });

/** The world's fake fal: it accepts {@link WORLD_FAL_KEY} and answers as `switches.falBehavior` says, read at each submit. */
export const startWorldFal = (switches: Switches): Promise<FakeFal> =>
  startFakeFal({
    key: WORLD_FAL_KEY,
    behave: () => switches.falBehavior,
    prices: () => WORLD_PRICES,
  });
