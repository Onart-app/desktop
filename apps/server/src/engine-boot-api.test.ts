/**
 * Opening the studio starts no engine and loads no model: a real studio on port 0 (its own data dir, a fake engine install under the
 * real engine setup, a fake ComfyUI in the real slot's place) reads the engine stopped after its boot; the first job then starts it.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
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

import type { FakeComfyEngine } from './testing/fake-comfy-engine.ts';
import type { StudioApp } from './create-app.ts';
import type { EngineSetupFactory } from './engines.ts';

let dataDir: string;
let home: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-engine-boot-'));
  home = join(dataDir, 'engine-home');
  mkdirSync(home, { recursive: true });
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** A studio over the real engine setup (its supervisor and status), whose ComfyUI engine is a fake that records every start and load. */
const startStudio = async () => {
  let fake: FakeComfyEngine | undefined;
  const engines: EngineSetupFactory = async (context) => {
    const real = await defaultEngineSetup(context);
    fake = makeFakeComfyEngine(join(context.dataDir, 'engine'));
    const engine = fake;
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
  if (fake === undefined) {
    throw new Error('the engines were not built');
  }
  return { client, fake };
};

describe('the studio’s boot and the engine', () => {
  it('starts no engine and loads no model at boot, reads the engine stopped, and starts it for the first job', async () => {
    await writeFakeEngineHome(home, 'a'.repeat(64));
    const { client, fake } = await startStudio();

    // after the boot, and after the calls that open the studio's screens
    await client.system.status();
    await client.projects.list();
    const status = await client.system.status();

    expect(status.engine.state).toBe('stopped');
    expect(fake.calls).toMatchObject({ ensureRunning: 0, stopped: 0, up: false });
    expect(fake.warms).toEqual([]);
    expect(fake.graphs).toEqual([]);
    // the supervisor wrote no record of a process of its own
    expect(existsSync(join(dataDir, 'run', 'engine.json'))).toBe(false);

    const [project] = await client.projects.list();
    if (project === undefined) {
      throw new Error('no sandbox');
    }
    const thread = await client.threads.ensure({ projectId: project.id, slug: 'first-job' });
    const submitted = SubmitResultSchema.parse(
      await client.generate.submit({
        projectId: project.id,
        threadId: thread.id,
        prompt: 'a yellow coin',
        model: 'qwen-image-2.1',
        mode: 't2i',
        profile: 'sketch',
        aspect: '4:5',
        seeds: [301],
      }),
    );
    await waitFor(async () => {
      const jobs = await client.jobs.list({ turnId: submitted.turnId });
      return jobs.length > 0 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state));
    }, 'the first job to end');

    expect(fake.calls.ensureRunning).toBeGreaterThan(0);
    expect(fake.calls.up).toBe(true);
    expect(fake.graphs).toHaveLength(1);
  });
});
