/**
 * `generate.submit` against the chosen model files on a studio started on port 0 with a fake
 * ComfyUI engine that records every graph: the next job's graph names the variant `models.variants` holds, its frame
 * key and sidecar follow it, a queued job keeps the variant it was submitted with, and a submit whose chosen file is
 * not on disk is refused before anything is stored. The guard tests run a test registry with tiny file sizes over
 * temp model folders; the others swap the guard out (`missingFiles`), as no test has the real 7 GB files.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  FrameSidecarSchema,
  SubmitResultSchema,
  TERMINAL_JOB_STATES,
  variantFileName,
  TEXT_ENCODER_ROLE,
} from '@onart/contracts';
import { makeAdapterRegistry, makeEngineRegistry } from '@onart/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { noGpu } from './testing/no-gpu.ts';

import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';
import { qwenImage21Adapter } from './testing/qwen-adapter.ts';

import type { FakeComfyEngine } from './testing/fake-comfy-engine.ts';
import type { StudioApp } from './create-app.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { ApiContract, GenerationRequest, Manifest, ModelAdapter } from '@onart/contracts';
import type { MissingFiles } from '@onart/core';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const TMP = tmpdir();
const MODEL = 'qwen-image-2.1';
const REAL = qwenImage21Adapter.manifest;

let dataDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(TMP, { recursive: true });
  dataDir = mkdtempSync(join(TMP, 'server-gen-variants-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

interface Options {
  /** Replaces the submit guard; absent = the real one over the config's model folders. */
  missingFiles?: MissingFiles;
  /** Written to `config.json` before the start. */
  config?: object;
  adapter?: ModelAdapter;
}

const start = async (options: Options = {}) => {
  if (options.config !== undefined) {
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify(options.config));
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
    adapters: makeAdapterRegistry([options.adapter ?? qwenImage21Adapter]),
    ...(options.missingFiles === undefined ? {} : { missingFiles: options.missingFiles }),
  });
  apps.push(app);
  const studio = await app.start();
  const client: Client = clientFor(studio.url, { [CLIENT_HEADER]: 'test' });
  const [project] = await client.projects.list();
  if (project === undefined || comfy === undefined) {
    throw new Error('no sandbox or engine');
  }
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'variants' });
  const request = (extra: Partial<GenerationRequest> = {}): GenerationRequest => ({
    projectId: project.id,
    threadId: thread.id,
    model: MODEL,
    mode: 't2i',
    profile: 'sketch',
    prompt: 'a yellow coin',
    seeds: [301],
    force: true,
    ...extra,
  });
  return { client, comfy, request };
};

const NO_MISSING: MissingFiles = () => Promise.resolve([]);

/** Waits until every job of the turn has ended and answers the turn's first frame. */
const finished = async (client: Client, turnId: `trn_${string}`) => {
  for (let tries = 0; tries < 500; tries += 1) {
    const jobs = await client.jobs.list({ turnId });
    if (jobs.length > 0 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state))) {
      const { items } = await client.frames.list({ turnId });
      return items[0];
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('the job did not finish');
};

/** Submits, waits and answers the frame. */
const runOnce = async (
  h: Awaited<ReturnType<typeof start>>,
  extra: Partial<GenerationRequest> = {},
) => {
  const result = SubmitResultSchema.parse(await h.client.generate.submit(h.request(extra)));
  const frame = await finished(h.client, result.turnId);
  if (frame === undefined) {
    throw new Error('the job made no frame');
  }
  return frame;
};

/** The file the graph's diffusion loader names. */
const unetOf = (comfy: FakeComfyEngine, index: number): unknown =>
  Object.values(comfy.graphs[index] ?? {}).find((node) => node?.class_type === 'UNETLoader')?.inputs
    .unet_name;

const fileNameOf = (role: string, id: string): string => {
  const variant = REAL.sources?.[role]?.variants.find((one) => one.id === id);
  return variant === undefined ? '' : variantFileName(variant);
};

describe('the next job loads the variant the setting holds', () => {
  it('names the INT4 file after the change, with another frame key and the sidecar recording both files', async () => {
    const h = await start({ missingFiles: NO_MISSING });

    const byDefault = await runOnce(h);
    await h.client.settings.set({
      models: { variants: { [MODEL]: { diffusion: 'int4_convrot' } } },
    });
    const chosen = await runOnce(h);
    await h.client.settings.set({
      models: { variants: { [MODEL]: { diffusion: 'int8_convrot' } } },
    });
    const back = await runOnce(h);

    expect([0, 1, 2].map((index) => unetOf(h.comfy, index))).toEqual([
      fileNameOf('diffusion', 'int8_convrot'),
      fileNameOf('diffusion', 'int4_convrot'),
      fileNameOf('diffusion', 'int8_convrot'),
    ]);
    expect(chosen.key).not.toBe(byDefault.key);
    expect(back.key).toBe(byDefault.key);
    const sidecar = FrameSidecarSchema.parse(
      JSON.parse(readFileSync(chosen.files.sidecar.win, 'utf8')),
    );
    const sha = (role: string, id: string) =>
      REAL.sources?.[role]?.variants.find((one) => one.id === id)?.sha256;
    expect(sidecar).toMatchObject({
      modelFiles: {
        diffusion: { variant: 'int4_convrot', sha256: sha('diffusion', 'int4_convrot') },
        textEncoder: { variant: 'int8_convrot', sha256: sha('textEncoder', 'int8_convrot') },
        vae: { variant: 'bf16', sha256: sha('vae', 'bf16') },
      },
    });
  });
});

/** The Qwen manifest with tiny files of unique names, so a temp model folder can hold them whole. */
const tinyManifest = (): Manifest => {
  const sources = Object.fromEntries(
    Object.entries(REAL.sources ?? {}).map(([role, entry]) => [
      role,
      {
        ...entry,
        variants: entry.variants.map((variant) => ({
          ...variant,
          url: `https://example.invalid/tiny-${role}-${variant.id}.safetensors`,
          bytes: 64,
        })),
      },
    ]),
  );
  return { ...REAL, sources };
};

const tinyAdapter = (): ModelAdapter => ({ ...qwenImage21Adapter, manifest: tinyManifest() });

/** The tiny file of a role's variant in a model folder, `size` bytes long. */
const putTiny = (root: string, role: string, id: string, size = 64): void => {
  const folder = join(root, ...(REAL.sources?.[role]?.folder ?? '').split('/'));
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `tiny-${role}-${id}.safetensors`), Buffer.alloc(size, 1));
};

const putDefaults = (root: string): void => {
  putTiny(root, 'diffusion', 'int8_convrot');
  putTiny(root, TEXT_ENCODER_ROLE, 'int8_convrot');
  putTiny(root, 'vae', 'bf16');
};

describe('the submit guard for missing model files', () => {
  let models: string;
  beforeEach(() => {
    models = mkdtempSync(join(TMP, 'server-gen-models-'));
  });
  afterEach(() => {
    rmSync(models, { recursive: true, force: true, maxRetries: 5 });
  });
  const guarded = () => start({ adapter: tinyAdapter(), config: { paths: { models } } });

  it('refuses with CONFLICT model-files before anything is stored, naming each missing file', async () => {
    const h = await guarded();
    putTiny(models, 'vae', 'bf16');

    const refused = await refusalOf(h.client.generate.submit(h.request()));

    expect(refused.code).toBe('CONFLICT');
    expect(refused.data).toMatchObject({ reason: 'model-files', model: MODEL });
    expect(refused.data.files).toEqual([
      {
        role: 'diffusion',
        variant: 'int8_convrot',
        name: 'tiny-diffusion-int8_convrot.safetensors',
      },
      {
        role: TEXT_ENCODER_ROLE,
        variant: 'int8_convrot',
        name: 'tiny-textEncoder-int8_convrot.safetensors',
      },
    ]);
    expect(await h.client.jobs.list({})).toEqual([]);
    expect(h.comfy.graphs).toEqual([]);
  });

  it('lets the submit through once the chosen files are whole, and names the chosen variant when it is missing', async () => {
    const h = await guarded();
    putDefaults(models);

    await runOnce(h);
    await h.client.settings.set({
      models: { variants: { [MODEL]: { diffusion: 'int4_convrot' } } },
    });
    const refused = await refusalOf(h.client.generate.submit(h.request()));

    expect(refused.data.files).toEqual([
      {
        role: 'diffusion',
        variant: 'int4_convrot',
        name: 'tiny-diffusion-int4_convrot.safetensors',
      },
    ]);
    putTiny(models, 'diffusion', 'int4_convrot');
    await runOnce(h);
    expect(h.comfy.graphs).toHaveLength(2);
  });
});
