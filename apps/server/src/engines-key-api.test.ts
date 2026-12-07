import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, SubmitResultSchema, TERMINAL_JOB_STATES } from '@onart/contracts';
import { TORCH_BUILDS } from '@onart/infra';
import { writeFakeEngineHome } from '@onart/infra/testing';
import { waitFor } from '@onart/contracts/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { defaultEngineSetup } from './engines.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor as studioClientFor } from './testing/studio-world.ts';

import type { EngineSetup, EngineSetupFactory } from './engines.ts';
import type { StudioApp } from './create-app.ts';
import type { ApiContract, GenerationRequest } from '@onart/contracts';
import type { EngineEntry } from '@onart/core';
import type { ContractRouterClient } from '@orpc/contract';

let dataDir: string;
let home: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-key-lock-'));
  home = join(dataDir, 'engine-home');
  mkdirSync(home, { recursive: true });
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** The real ComfyUI slot over a fake install at `home`, its process swapped for the fake engine. */
const startStudio = async () => {
  let real: EngineSetup | undefined;
  const engines: EngineSetupFactory = async (context) => {
    real = await defaultEngineSetup(context);
    const realSetup = real;
    const fake = makeFakeComfyEngine(join(context.dataDir, 'engine'));
    const entryOf = (entry: EngineEntry): EngineEntry =>
      entry.engine.kind === 'comfy' ? { ...entry, engine: fake } : entry;
    return {
      ...realSetup,
      registry: {
        get: (kind) => {
          const entry = realSetup.registry.get(kind);
          return entry === undefined ? undefined : entryOf(entry);
        },
        all: () => realSetup.registry.all().map(entryOf),
      },
    };
  };
  const layout = { ...runtimeLayout(), engineHome: () => home };
  const app = createApp(await loadConfig({ dataDir, port: 0 }, layout), {
    layout,
    engines,
    gpu: noGpu,
    // the Qwen files are not on this disk
    missingFiles: () => Promise.resolve([]),
  });
  apps.push(app);
  const studio = await app.start();
  const client: ContractRouterClient<ApiContract> = studioClientFor(studio.url, {
    [CLIENT_HEADER]: 'test',
  });
  const [project] = await client.projects.list();
  if (project === undefined || real?.comfy === undefined) {
    throw new Error('no sandbox or engine');
  }
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'red-scarf' });
  return { client, project, thread, slot: real.comfy, entry: () => real?.registry.get('comfy') };
};

describe('a frame keeps its key across an engine update', () => {
  it('names the torch build, not the lock file, and answers `cached` after the lock moved', async () => {
    await writeFakeEngineHome(home, 'a'.repeat(64));
    const h = await startStudio();
    expect(h.entry()?.lock).toBe(TORCH_BUILDS.cu130.keyLock);

    const submit = async () => {
      const request = {
        projectId: h.project.id,
        threadId: h.thread.id,
        prompt: 'a yellow coin',
        model: 'qwen-image-2.1',
        mode: 't2i',
        profile: 'sketch',
        aspect: '4:5',
        seeds: [201],
      } as GenerationRequest;
      const result = SubmitResultSchema.parse(await h.client.generate.submit(request));
      await waitFor(async () => {
        const jobs = await h.client.jobs.list({ turnId: result.turnId });
        return jobs.length > 0 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state));
      }, 'the jobs of the turn to end');
      return result;
    };

    expect((await submit()).cached).toEqual([]);

    // the engine update: another lock file, the same torch build
    await writeFakeEngineHome(home, 'b'.repeat(64));
    await h.slot.reload();

    expect(h.entry()?.lock).toBe(TORCH_BUILDS.cu130.keyLock);
    expect((await submit()).cached).toHaveLength(1);
  });
});
