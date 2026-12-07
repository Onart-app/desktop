import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  FrameSidecarSchema,
  LoraEntrySchema,
  SubmitResultSchema,
  TERMINAL_JOB_STATES,
} from '@onart/contracts';
import { makeEngineRegistry } from '@onart/core';
import { makeStubEngine } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { fluxHeader, kohyaQwenHeader, kreaHeader, qwenHeader } from './testing/lora-headers.ts';
import { generatedFrames } from './testing/generated-frames.ts';
import { noGpu } from './testing/no-gpu.ts';
import { safetensorsBytes } from './testing/safetensors.ts';

import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { FakeComfyEngine } from './testing/fake-comfy-engine.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { StudioApp } from './create-app.ts';
import type { ApiContract, GenerationRequest, Job } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const QWEN = 'qwen-image-2.1';

let dataDir: string;
let models: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-loras-'));
  models = mkdtempSync(join(tmpdir(), 'server-loras-models-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  rmSync(models, { recursive: true, force: true, maxRetries: 5 });
});

/** The two temp LoRA folders standing in for the two model roots: never the user's own. */
const FOLDERS = () => [join(models, 'desktop', 'loras'), join(models, 'shared', 'loras')];

const drop = (folder: number, name: string, header: unknown, data?: string): string => {
  const path = join(FOLDERS()[folder] ?? '', name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, safetensorsBytes(header, data));
  return path;
};

/** The sha256 of the file `drop` writes for this header and data. */
const sha256Of = (header: unknown, data: string): string =>
  createHash('sha256').update(safetensorsBytes(header, data)).digest('hex');

interface Harness {
  readonly client: Client;
  readonly comfy: FakeComfyEngine;
  readonly opened: string[];
  readonly dropFolder: string;
  readonly project: { id: `prj_${string}` };
  readonly thread: { id: `thr_${string}` };
}

/** A studio over the temp LoRA folders, a recording opener, the real stub and a fake `comfy`. */
const startStudio = async (): Promise<Harness> => {
  let comfy: FakeComfyEngine | undefined;
  const engines: EngineSetupFactory = (context) => {
    const engineDir = join(context.dataDir, 'engine');
    comfy = makeFakeComfyEngine(engineDir);
    return Promise.resolve({
      registry: makeEngineRegistry([
        { engine: comfy, version: 'fake comfy', lock: 'lock.test', usesGpu: false },
        {
          engine: makeStubEngine({ engineDir }),
          version: 'stub 1',
          lock: 'stub.1',
          usesGpu: false,
        },
      ]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    });
  };
  const opened: string[] = [];
  const opener = {
    open: (path: string) => {
      opened.push(path);
      return Promise.resolve();
    },
  };
  const dropFolder = FOLDERS()[0] ?? '';
  const app = createApp(await loadConfig({ dataDir, port: 0 }), {
    engines,
    gpu: noGpu,
    missingFiles: () => Promise.resolve([]),
    loras: { folders: FOLDERS(), dropFolder, opener },
  });
  apps.push(app);
  const studio = await app.start();
  const client = clientFor(studio.url);
  const [project] = await client.projects.list();
  if (project === undefined || comfy === undefined) {
    throw new Error('no sandbox or engine');
  }
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'red-scarf' });
  return { client, comfy, opened, dropFolder, project, thread };
};

const submit = async (h: Harness, extra: Partial<GenerationRequest>) => {
  const result = SubmitResultSchema.parse(
    await h.client.generate.submit({
      projectId: h.project.id,
      threadId: h.thread.id,
      prompt: 'a yellow coin',
      model: QWEN,
      mode: 't2i',
      profile: 'sketch',
      seeds: [1],
      ...extra,
    }),
  );
  for (let tries = 0; tries < 500; tries += 1) {
    const jobs: Job[] = await h.client.jobs.list({ turnId: result.turnId });
    if (jobs.length > 0 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state))) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const { items } = await h.client.frames.list({ turnId: result.turnId });
  return { result, frames: generatedFrames(items.reverse()) };
};

// What the catalog judges, orders and joins is core's (loras/**.test.ts), what a request with LoRAs refuses and keys is
// generation/application/submit-loras.test.ts, the graph is the adapters'. Here: real files, real hashing, the database and the pipeline.
describe('loras.list on real files in temp model folders', () => {
  it('tells Qwen 2.1, Qwen 1.x, Krea 2 and FLUX.2 files apart by keys and shapes', async () => {
    drop(0, 'ink.safetensors', qwenHeader({ metadata: { trigger_word: 'inkwash' } }));
    drop(0, 'style\\kohya.safetensors', kohyaQwenHeader());
    drop(0, 'old-qwen.safetensors', qwenHeader({ blocks: 60, inDim: 3072 }));
    drop(1, 'krea.safetensors', kreaHeader());
    drop(1, 'flux.safetensors', fluxHeader());
    writeFileSync(join(FOLDERS()[1] ?? '', 'readme.txt'), 'not a lora');
    writeFileSync(join(FOLDERS()[0] ?? '', 'bad.safetensors'), 'definitely not safetensors bytes');
    const h = await startStudio();

    const entries = (await h.client.loras.list({ model: QWEN })).map((entry) =>
      LoraEntrySchema.parse(entry),
    );

    expect(entries.map((entry) => [entry.name, entry.compatibility])).toEqual([
      ['ink.safetensors', 'compatible'],
      ['style\\kohya.safetensors', 'compatible'],
      ['bad.safetensors', 'unknown'],
      ['flux.safetensors', 'incompatible'],
      ['krea.safetensors', 'incompatible'],
      ['old-qwen.safetensors', 'incompatible'],
    ]);
    expect(entries[0]).toMatchObject({ triggerWords: ['inkwash'] });
    expect(entries.find((entry) => entry.name === 'old-qwen.safetensors')?.reason).toBe(
      'Made for a model with 60 blocks; Qwen-Image 2.1 has 32',
    );
    expect(entries.find((entry) => entry.name === 'bad.safetensors')?.reason).toContain(
      'Not a safetensors file',
    );
    // Without a model nothing is judged; a model that takes no LoRAs refuses all.
    expect((await h.client.loras.list({})).map((entry) => entry.compatibility)).toEqual(
      Array.from({ length: entries.length }, () => 'unknown'),
    );
    expect((await refusalOf(h.client.loras.list({ model: 'nope' }))).code).toBe('NOT_FOUND');
  });

  it('shows a file dropped into the folder while the studio runs, with its hash soon after, and opens the drop folder through the port', async () => {
    const h = await startStudio();
    expect(await h.client.loras.list({ model: QWEN })).toEqual([]);

    const path = drop(0, 'fresh.safetensors', qwenHeader(), 'fresh-data');

    const [entry] = await h.client.loras.list({ model: QWEN });
    expect(entry).toMatchObject({ name: 'fresh.safetensors', compatibility: 'compatible' });
    expect(entry?.path.win).toBe(path);
    let hashed = entry?.sha256 ?? null;
    for (let tries = 0; hashed === null && tries < 200; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      hashed = (await h.client.loras.list({ model: QWEN }))[0]?.sha256 ?? null;
    }
    expect(hashed).toBe(sha256Of(qwenHeader(), 'fresh-data'));
    // the drop folder opens through the port, never Explorer, and the answer says which
    expect((await h.client.loras.openFolder()).path.win).toBe(h.dropFolder);
    expect(h.opened).toEqual([h.dropFolder]);
  });

  it('keeps the user’s trigger words in the database, over the file’s own', async () => {
    drop(0, 'ink.safetensors', qwenHeader({ metadata: { trigger_word: 'inkwash' } }));
    const h = await startStudio();

    expect(
      await h.client.loras.setTriggerWords({ name: 'INK', triggerWords: ['ohwx', 'style'] }),
    ).toEqual({
      name: 'ink.safetensors',
      triggerWords: ['ohwx', 'style'],
    });
    expect((await h.client.loras.list({ model: QWEN }))[0]?.triggerWords).toEqual([
      'ohwx',
      'style',
    ]);
    expect(await h.client.loras.setTriggerWords({ name: 'ink', triggerWords: [] })).toMatchObject({
      triggerWords: ['inkwash'],
    });
    expect(
      (await refusalOf(h.client.loras.setTriggerWords({ name: 'gone', triggerWords: ['x'] }))).code,
    ).toBe('NOT_FOUND');
  });

  it('answers what a file’s own header recommends', async () => {
    const metadata = { recommended_strength: '0.7', trigger_word: 'inkwash' };
    drop(0, 'ink.safetensors', qwenHeader({ metadata }));
    const h = await startStudio();

    expect(await h.client.loras.recommended({ model: QWEN, name: 'INK' })).toMatchObject({
      name: 'ink.safetensors',
      strength: { value: 0.7, source: 'file' },
      triggerWords: ['inkwash'],
      triggerSource: 'file',
    });
  });
});

describe('a request with LoRAs through the pipeline', () => {
  it('chains LoraLoaderModelOnly in the graph and records the LoRA in the frame and sidecar', async () => {
    drop(0, 'style\\ink.safetensors', qwenHeader(), 'ink-data');
    const h = await startStudio();

    const { frames, result } = await submit(h, { loras: [{ name: 'style/INK', strength: 0.6 }] });

    const resolved = [
      {
        name: 'style\\ink.safetensors',
        sha256: sha256Of(qwenHeader(), 'ink-data'),
        strength: 0.6,
      },
    ];
    expect(result.warnings).toEqual([]);
    expect(frames[0]?.loras).toEqual(resolved);
    const lora = Object.values(h.comfy.graphs[0] ?? {}).find(
      (node) => node?.class_type === 'LoraLoaderModelOnly',
    );
    expect(lora?.inputs).toMatchObject({
      lora_name: 'style\\ink.safetensors',
      strength_model: 0.6,
    });
    const sidecar = FrameSidecarSchema.parse(
      JSON.parse(readFileSync(frames[0]?.files.sidecar.win ?? '', 'utf8')),
    );
    expect(sidecar).toMatchObject({ loras: resolved });
  });
});
