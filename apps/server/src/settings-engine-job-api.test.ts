/**
 * A change of `engine.flags` while a job runs, through a real studio on port 0 (its own data dir, a fake engine under the real slot):
 * `settings.set` answers at once and the engine, which is never cut off mid-job, starts with the new flags at its next start.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, SubmitResultSchema, TERMINAL_JOB_STATES } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { writeFakeEngineHome } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { defaultEngineSetup } from './engines.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { EngineJob, GenerationRequest } from '@onart/contracts';

let dataDir: string;
let home: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-flags-job-'));
  home = join(dataDir, 'engine-home');
  mkdirSync(home, { recursive: true });
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** A studio whose ComfyUI process is the fake engine: it records the flags of each start and holds a job while `gate.open` is false. */
const startStudio = async () => {
  const starts: (readonly string[])[] = [];
  const gate = { open: false, running: 0 };
  const engines: EngineSetupFactory = async (context) => {
    const real = await defaultEngineSetup(context);
    const slot = real.comfy;
    if (slot === undefined) {
      throw new Error('no engine slot');
    }
    const fake = makeFakeComfyEngine(join(context.dataDir, 'engine'));
    let flags: readonly string[] | null = null;
    const storedFlags = (): readonly string[] =>
      (context.liveConfig ?? (() => context.config))().engine?.flags ?? [];
    const begin = (): void => {
      if (!fake.calls.up) {
        flags = storedFlags();
        starts.push(flags);
      }
    };
    const engine = {
      ...fake,
      ensureRunning: () => {
        begin();
        return fake.ensureRunning();
      },
      run: async (
        job: EngineJob,
        ...rest: Parameters<typeof fake.run> extends [unknown, ...infer R] ? R : never
      ) => {
        begin();
        gate.running += 1;
        await waitFor(() => gate.open, 'the test to release the job');
        gate.running -= 1;
        return fake.run(job, ...rest);
      },
      stop: async () => {
        await fake.stop();
        flags = null;
      },
    };
    const entryOf = <T extends { engine: { kind: string } }>(entry: T): T =>
      entry.engine.kind === 'comfy' ? { ...entry, engine } : entry;
    return {
      ...real,
      registry: {
        get: (kind) => {
          const entry = real.registry.get(kind);
          return entry === undefined ? undefined : entryOf(entry);
        },
        all: () => real.registry.all().map(entryOf),
      },
      comfy: { ...slot, flags: () => ({ known: () => undefined, started: () => flags }) },
    };
  };
  const layout = { ...runtimeLayout(), engineHome: () => home };
  const app = createApp(await loadConfig({ dataDir, port: 0 }, layout), {
    layout,
    engines,
    gpu: noGpu,
    missingFiles: () => Promise.resolve([]),
  });
  apps.push(app);
  const studio = await app.start();
  const client = clientFor(studio.url, { [CLIENT_HEADER]: 'test' });
  const [project] = await client.projects.list();
  if (project === undefined) {
    throw new Error('no sandbox');
  }
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'red-scarf' });
  const submit = async (seed: number) => {
    const request = {
      projectId: project.id,
      threadId: thread.id,
      prompt: 'a yellow coin',
      model: 'qwen-image-2.1',
      mode: 't2i',
      profile: 'sketch',
      aspect: '4:5',
      seeds: [seed],
    } as GenerationRequest;
    return SubmitResultSchema.parse(await client.generate.submit(request));
  };
  const ended = async (turnId: `trn_${string}`) =>
    waitFor(async () => {
      const jobs = await client.jobs.list({ turnId });
      return jobs.length > 0 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state));
    }, 'the jobs of the turn to end');
  return { client, starts, gate, submit, ended };
};

describe('engine.flags while a job runs', () => {
  it('answers at once, leaves the running engine alone, and starts the next one with the new flags', async () => {
    await writeFakeEngineHome(home, 'a'.repeat(64));
    const h = await startStudio();
    const first = await h.submit(201);
    await waitFor(() => h.gate.running > 0, 'the job to be held in the engine');
    expect(h.starts).toEqual([[]]);

    const set = await h.client.settings.set({ engine: { flags: ['--lowvram'] } });
    const another = await h.client.settings.set({ previews: { sharp: true } });

    expect(set.engine).toMatchObject({ flags: ['--lowvram'], pending: true });
    expect(another.previews?.sharp).toBe(true);
    expect(h.starts).toEqual([[]]); // never mid-job

    h.gate.open = true;
    await h.ended(first.turnId);
    await h.client.system.stopEngine(); // the engine's idle stop
    await h.submit(202);
    await waitFor(() => h.starts.length === 2, 'the engine to start again');

    expect(h.starts[1]).toEqual(['--lowvram']);
  });
});
