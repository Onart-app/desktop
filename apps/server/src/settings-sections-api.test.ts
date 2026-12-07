/**
 * `settings.set` for the `devices` and `models.variants` sections on a studio started on
 * port 0 with its own data dir: the live mark, the stored answer, `settings.changed`, the refusal the registry makes and the
 * next job's graph reading the setting without a restart while its frame key stays the same. The merge and the refusal
 * rules are `settings-devices.test.ts` and `settings-models.test.ts`; the generic write path is `settings-api.test.ts`.
 * The Qwen adapter runs for real, with its BF16 text encoder flagged `cpu` as a test fixture (the real manifest flags none
 * until the CPU encoder is proven on this engine): the CPU placement needs the setting AND an encoder variant with `cpu`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  SettingsSetResultSchema,
  StudioEventSchema,
  SubmitResultSchema,
  TERMINAL_JOB_STATES,
  TEXT_ENCODER_ROLE,
} from '@onart/contracts';
import { makeAdapterRegistry, makeEngineRegistry } from '@onart/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { noGpu } from './testing/no-gpu.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';

import { refusalOf } from './testing/refusal.ts';
import { clientFor as studioClientFor } from './testing/studio-world.ts';
import { qwenImage21Adapter } from './testing/qwen-adapter.ts';

import type { FakeComfyEngine } from './testing/fake-comfy-engine.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { StudioApp } from './create-app.ts';
import type { ApiContract, GenerationRequest, ModelAdapter } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const clientFor = (url: string): Client => studioClientFor(url, { [CLIENT_HEADER]: 'test' });

const TMP = tmpdir();
const MODEL = 'qwen-image-2.1';

const encoder = qwenImage21Adapter.manifest.sources?.[TEXT_ENCODER_ROLE];
if (encoder === undefined) {
  throw new Error('the Qwen manifest has no text encoder sources');
}
type EncoderVariant = (typeof encoder.variants)[number];
const withoutCpu = (variant: EncoderVariant): EncoderVariant => {
  const copy = { ...variant };
  delete copy.cpu;
  return copy;
};
/** The Qwen adapter with its text encoder variants replaced by `change` of the ones with `cpu` cleared. */
const withEncoder = (change: (variant: EncoderVariant) => EncoderVariant): ModelAdapter => ({
  ...qwenImage21Adapter,
  manifest: {
    ...qwenImage21Adapter.manifest,
    sources: {
      ...qwenImage21Adapter.manifest.sources,
      [TEXT_ENCODER_ROLE]: {
        ...encoder,
        variants: encoder.variants.map((variant) => change(withoutCpu(variant))),
      },
    },
  },
});
/** The Qwen adapter with its BF16 encoder alone known to run on the CPU: a fixture manifest, the graph builder is the real one. */
const withCpuEncoder: ModelAdapter = withEncoder((variant) =>
  variant.id === 'bf16' ? { ...variant, cpu: true as const } : variant,
);
/** The adapter as shipped: its INT8 encoder runs on the CPU. */
const shipped: ModelAdapter = qwenImage21Adapter;
/** The same adapter with no variant marked `cpu`: nothing of it can be put on the processor. */
const noCpuVariant: ModelAdapter = withEncoder((variant) => variant);

let dataDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(TMP, { recursive: true });
  dataDir = mkdtempSync(join(TMP, 'server-devices-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const configPath = (): string => join(dataDir, 'config.json');
const configText = (): string => {
  try {
    return readFileSync(configPath(), 'utf8');
  } catch {
    return '';
  }
};
const configFile = (): Record<string, unknown> =>
  JSON.parse(configText() || '{}') as Record<string, unknown>;

const start = async (adapter: ModelAdapter = withCpuEncoder, configJson?: object) => {
  if (configJson !== undefined) {
    writeFileSync(configPath(), JSON.stringify(configJson));
  }
  let comfy: FakeComfyEngine | undefined;
  const engines: EngineSetupFactory = (context) => {
    comfy = makeFakeComfyEngine(join(context.dataDir, 'engine'));
    return Promise.resolve({
      registry: makeEngineRegistry([
        { engine: comfy, version: 'fake comfy', lock: 'lock.test', usesGpu: false },
      ]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    });
  };
  const app = createApp(await loadConfig({ dataDir, port: 0 }), {
    engines,
    gpu: noGpu,
    adapters: makeAdapterRegistry([adapter]),
    // the Qwen files are not on this disk: the submit guard is covered by generation-variants-api.test.ts
    missingFiles: () => Promise.resolve([]),
  });
  apps.push(app);
  const studio = await app.start();
  const client = clientFor(studio.url);
  if (comfy === undefined) {
    throw new Error('no engine was built');
  }
  return { client, comfy, studio };
};

const DIFFUSION = 'diffusion';

/** The node that loads the text encoder (the entry's node ids are the template's own). */
const encoderOf = (graph: FakeComfyEngine['graphs'][number] | undefined) =>
  Object.values(graph ?? {}).find((node) => node?.class_type === 'CLIPLoader');

/** The `settings.changed` events of a studio so far. */
const changedOf = (studio: {
  events: { readAfter: (id: number) => { type: string; data: unknown }[] };
}) =>
  studio.events
    .readAfter(0)
    .map((event) => StudioEventSchema.parse(event))
    .filter((event) => event.type === 'settings.changed');

describe('settings.set devices', () => {
  it('starts with every model on the GPU, and offers the CPU only for a model with an encoder variant that has cpu', async () => {
    const supports = async (adapter: ModelAdapter) => {
      const { client } = await start(adapter);
      expect((await client.settings.get()).devices).toEqual({ textEncoder: {} });
      return (await client.models.list({ missing: true })).find((model) => model.id === MODEL)
        ?.supports;
    };

    expect((await supports(withCpuEncoder))?.cpuTextEncoder).toBe(true);
    await Promise.all(apps.splice(0).map((app) => app.stop()));
    await Promise.all(apps.splice(0).map((app) => app.stop()));
    expect((await supports(shipped))?.cpuTextEncoder).toBe(true);
    await Promise.all(apps.splice(0).map((app) => app.stop()));
    expect(await supports(noCpuVariant)).not.toHaveProperty('cpuTextEncoder');
  });

  it('marks the key live, stores the model on cpu next to the other keys, answers it and announces settings.changed', async () => {
    const { client, studio } = await start(withCpuEncoder, {
      ports: { engine: 9355 },
      devices: { textEncoder: { other: 'cpu' } },
    });

    const result = SettingsSetResultSchema.parse(
      await client.settings.set({ devices: { textEncoder: { [MODEL]: 'cpu' } } }),
    );

    expect(result.devices).toEqual({ textEncoder: { other: 'cpu', [MODEL]: 'cpu' } });
    expect((await client.settings.get()).devices).toEqual(result.devices);
    expect(configFile()).toMatchObject({ ports: { engine: 9355 }, devices: result.devices });
    const changed = changedOf(studio);
    expect(changed).toHaveLength(1);
    expect(changed[0]?.data).toMatchObject({ devices: result.devices });
  });

  it('refuses cpu for an unknown model and for one with no cpu encoder variant, and the whole call writes nothing', async () => {
    const { client } = await start(noCpuVariant);
    const before = configText();

    const ghost = await refusalOf(
      client.settings.set({ devices: { textEncoder: { 'no-such-model': 'cpu' } } }),
    );
    const unfit = await refusalOf(
      client.settings.set({
        llm: { model: 'kept-out' },
        devices: { textEncoder: { [MODEL]: 'cpu' } },
      }),
    );

    expect([ghost.code, unfit.code]).toEqual(['INVALID_INPUT', 'INVALID_INPUT']);
    expect(ghost.data).toMatchObject({ key: 'devices.textEncoder', model: 'no-such-model' });
    expect(configText()).toBe(before);
    expect((await client.settings.get()).llm.model).toBeUndefined();
    // gpu stays allowed: it is the default, and it clears a stale entry
    await client.settings.set({ devices: { textEncoder: { [MODEL]: 'gpu' } } });
  });
});

describe('settings.set models.variants', () => {
  it('marks the key live, stores the choice, answers it and announces settings.changed; a stale stored id is replaced', async () => {
    const { client, studio } = await start(withCpuEncoder, {
      models: { variants: { [MODEL]: { [DIFFUSION]: 'gone' } } },
    });
    expect((await client.settings.get()).models.variants[MODEL]).toEqual({ [DIFFUSION]: 'gone' });

    const result = SettingsSetResultSchema.parse(
      await client.settings.set({
        models: { variants: { [MODEL]: { [DIFFUSION]: 'int4_convrot' } } },
      }),
    );

    expect(result.models.variants).toEqual({ [MODEL]: { [DIFFUSION]: 'int4_convrot' } });
    expect((await client.settings.get()).models).toEqual(result.models);
    expect(configFile().models).toEqual({ variants: result.models.variants });
    expect(changedOf(studio)[0]?.data).toMatchObject({ models: result.models });
  });

  it('refuses a variant the registry cannot honour, and the whole call writes nothing', async () => {
    const { client } = await start();
    const before = configText();

    const refused = await refusalOf(
      client.settings.set({
        llm: { model: 'kept-out' },
        models: { variants: { [MODEL]: { [DIFFUSION]: 'q2' } } },
      }),
    );

    expect(refused.code).toBe('INVALID_INPUT');
    expect(refused.data).toMatchObject({ key: 'models.variants', model: MODEL, variant: 'q2' });
    expect(configText()).toBe(before);
    expect((await client.settings.get()).llm.model).toBeUndefined();
  });
});

describe('the next job reads the setting', () => {
  const request = (project: string, thread: string): GenerationRequest =>
    ({
      projectId: project,
      threadId: thread,
      model: MODEL,
      mode: 't2i',
      profile: 'sketch',
      prompt: 'a yellow coin',
      seeds: [301],
      force: true,
    }) as GenerationRequest;

  /** A function that runs one job to its end and answers the frame's key. */
  const runnerOf = async (client: Client): Promise<() => Promise<string>> => {
    const [project] = await client.projects.list();
    if (project === undefined) {
      throw new Error('no sandbox project');
    }
    const thread = await client.threads.ensure({ projectId: project.id, slug: 'main' });
    return async () => {
      const result = SubmitResultSchema.parse(
        await client.generate.submit(request(project.id, thread.id)),
      );
      for (let tries = 0; tries < 500; tries += 1) {
        const jobs = await client.jobs.list({ turnId: result.turnId });
        if (jobs.length > 0 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state))) {
          const { items } = await client.frames.list({ turnId: result.turnId });
          return items[0]?.key ?? '';
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error('the job did not finish');
    };
  };

  it('builds the graph with the CPU encoder only while the setting says cpu AND the chosen encoder variant has cpu, with no restart and the same frame key', async () => {
    const { client, comfy } = await start(withCpuEncoder);
    const runOnce = await runnerOf(client);
    const chooseEncoder = (variant: string) =>
      client.settings.set({ models: { variants: { [MODEL]: { [TEXT_ENCODER_ROLE]: variant } } } });
    await client.settings.set({ devices: { textEncoder: { [MODEL]: 'cpu' } } });

    await runOnce(); // the default INT8 encoder: never shown to load on the CPU
    await chooseEncoder('bf16');
    const keyOnCpu = await runOnce();
    await client.settings.set({ devices: { textEncoder: { [MODEL]: 'gpu' } } });
    const keyOnGpu = await runOnce();

    expect(comfy.graphs.map((graph) => encoderOf(graph)?.inputs.device)).toEqual([
      'default',
      'cpu',
      'default',
    ]);
    expect(keyOnCpu).not.toBe('');
    expect(keyOnGpu).toBe(keyOnCpu);
    // nothing else of the graph moved: only the text encoder node, and the file name the job id makes
    const [, onCpu, onGpu] = comfy.graphs;
    const without = (graph: typeof onCpu): object =>
      Object.fromEntries(
        Object.entries(graph ?? {}).filter(
          ([, node]) => node?.class_type !== 'CLIPLoader' && node?.class_type !== 'SaveImage',
        ),
      );
    expect(without(onGpu)).toEqual(without(onCpu));
  });

  it('ignores a stored cpu entry for a model with no cpu encoder variant', async () => {
    // a hand-edited config.json, or a flag withdrawn after a regression: the UI hides the switch then, so the job must not obey it
    const { client, comfy } = await start(noCpuVariant, {
      devices: { textEncoder: { [MODEL]: 'cpu' } },
    });
    const runOnce = await runnerOf(client);

    await runOnce();

    expect(comfy.graphs.map((graph) => encoderOf(graph)?.inputs.device)).toEqual(['default']);
  });
});
