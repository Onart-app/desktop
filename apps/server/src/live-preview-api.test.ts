import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, StudioEventSchema } from '@onart/contracts';
import { makeEngineRegistry } from '@onart/core';
import {
  COMFY_CLASSIC_LOADING_ARGS,
  COMFY_PREVIEW_ARGS,
  lockSha256,
  makeStubEngine,
  parseEngineFlagNames,
} from '@onart/infra';
import { writeFakeEngineHome } from '@onart/infra/testing';
import pino from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { comfyEngineOptions, comfySupervisorOptions } from './engines.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor as studioClientFor } from './testing/studio-world.ts';

import type { StudioConfig } from './config.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { RunningStudio, StudioApp } from './create-app.ts';
import type {
  ApiContract,
  EngineJob,
  Job,
  JobId,
  PreviewDecoderInfo,
  StudioEvent,
} from '@onart/contracts';
import type { EngineSupervisor } from '@onart/core';
import type { ContractRouterClient } from '@orpc/contract';

let dataDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-live-preview-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** The real stub (held after a step by `afterStep`, so a preview is there to fetch) and a fake `comfy` one. */
const engines =
  (afterStep?: (step: number) => Promise<void>): EngineSetupFactory =>
  ({ dataDir: root }) => {
    const engineDir = join(root, 'engine');
    return Promise.resolve({
      registry: makeEngineRegistry([
        {
          engine: makeFakeComfyEngine(engineDir),
          version: 'fake comfy',
          lock: 'lock.test',
          usesGpu: false,
        },
        {
          engine: makeStubEngine({ engineDir, ...(afterStep === undefined ? {} : { afterStep }) }),
          version: 'stub 1',
          lock: 'stub.1',
          usesGpu: false,
        },
      ]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    });
  };

const startStudio = async (afterStep?: (step: number) => Promise<void>): Promise<RunningStudio> => {
  const app = createApp(await loadConfig({ dataDir, port: 0 }), {
    engines: engines(afterStep),
    gpu: noGpu,
  });
  apps.push(app);
  return app.start();
};

type Client = ContractRouterClient<ApiContract>;

const clientFor = (url: string): Client =>
  studioClientFor(url, { [CLIENT_HEADER]: 'preview-test' });

/** A raw GET with a chosen `Host` header: what a DNS-rebinding page would send. */
const rawGet = (
  port: number,
  path: string,
  host: string,
): Promise<{ status: number; body: string }> =>
  new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') });
      });
    });
    req.on('error', reject);
    req.end();
  });

/** Submits a 3-step stub job and returns its id. */
const submitSlowJob = async (client: Client): Promise<JobId> => {
  const [project] = await client.projects.list();
  if (project === undefined) {
    throw new Error('no sandbox project');
  }
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'main' });
  const submitted = await client.generate.submit({
    projectId: project.id,
    threadId: thread.id,
    model: 'stub',
    mode: 'pattern',
    prompt: 'a live preview',
    profile: 'sketch',
    aspect: '4:5',
    advanced: { steps: 3 },
    seeds: [3],
    author: 'user',
  });
  const [id] = submitted.jobIds;
  if (id === undefined) {
    throw new Error('no job was made');
  }
  return id;
};

/** Reads the stream until a `job.updated` of `id` satisfies `wanted`, and returns that job. */
const nextJobUpdate = async (
  stream: AsyncIterator<StudioEvent>,
  id: JobId,
  wanted: (job: Job) => boolean,
): Promise<Job> => {
  for (;;) {
    const job = jobOf(await nextEvent(stream), id);
    if (job !== undefined && wanted(job)) {
      return job;
    }
  }
};

/** The next event of the stream; the end of the stream fails the test. */
const nextEvent = async (stream: AsyncIterator<StudioEvent>): Promise<StudioEvent> => {
  const next = await stream.next();
  if (next.done === true) {
    throw new Error('the event stream ended');
  }
  return StudioEventSchema.parse(next.value);
};

/** The job `id` as a `job.updated` event carries it, or undefined for any other event. */
const jobOf = (event: StudioEvent, id: JobId): Job | undefined =>
  event.type === 'job.updated' && event.data.id === id ? event.data : undefined;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

describe('GET /jobs/:id/preview', () => {
  it('serves the latest preview while the job runs, and nothing once it has ended', async () => {
    // the job stays `running` after its first step until the test has looked at its preview
    const looked = Promise.withResolvers<undefined>();
    const studio = await startStudio((step) => (step === 1 ? looked.promise : Promise.resolve()));
    const client = clientFor(studio.url);
    const stream = await client.events();
    const id = await submitSlowJob(client);

    // the first job.updated of this job that carries a preview revision
    const first = await nextJobUpdate(stream, id, (job) => job.progress?.preview !== undefined);
    const revision = first.progress?.preview;
    expect(revision).toBeGreaterThan(0);

    const running = await fetch(`${studio.url}/jobs/${id}/preview?rev=${String(revision)}`);
    expect(running.status).toBe(200);
    expect(running.headers.get('content-type')).toBe('image/png');
    expect(running.headers.get('cache-control')).toBe('no-store');
    expect([...new Uint8Array(await running.arrayBuffer()).subarray(0, 4)]).toEqual(PNG_SIGNATURE);
    const noQuery = await fetch(`${studio.url}/jobs/${id}/preview`); // rev is only a cache key
    expect(noQuery.status).toBe(200);
    await noQuery.arrayBuffer();

    // let the job go on to its end, then the preview is gone
    looked.resolve(undefined);
    await nextJobUpdate(stream, id, (job) => job.state === 'done');
    const done = await fetch(`${studio.url}/jobs/${id}/preview?rev=${String(revision)}`);
    expect(done.status).toBe(204);
    expect(await done.text()).toBe('');
    await stream.return(undefined);
  });

  it('answers NOT_FOUND for an id that is not a job and an empty 204 for a job with nothing to show, behind the Host guard and with no client header', async () => {
    const studio = await startStudio();
    const port = Number(new URL(studio.url).port);

    const notAnId = await fetch(`${studio.url}/jobs/not-an-id/preview`); // no x-onart-client: a plain miss
    expect(notAnId.status).toBe(404);
    expect(((await notAnId.json()) as { code: string }).code).toBe('NOT_FOUND');
    const neverRan = await fetch(`${studio.url}/jobs/job_0000000000/preview`);
    expect(neverRan.status).toBe(204);
    const refused = await rawGet(port, '/jobs/job_0000000000/preview', 'evil.example');
    expect(refused.status).toBe(400);
    expect(refused.body).toContain('not allowed');
  });
});

/** The device an install's torch check found on a PC with an NVIDIA card. */
const GPU_DEVICE = { kind: 'cuda', name: 'NVIDIA GeForce RTX 3090', totalMb: 24_576 };

describe('before a ComfyUI start', () => {
  // the shipped lock is the installed one, and the shipped launcher is newer than the home's
  const prepare = async (mode: 'dev' | 'packaged', ownsEngineHome = mode === 'packaged') => {
    const resources = join(dataDir, `resources-${mode}`);
    const home = join(dataDir, `home-${mode}`);
    for (const folder of [resources, home]) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'requirements.lock'), '# lock\n');
    }
    writeFileSync(join(resources, 'launch.py'), '# the tree\n');
    // a pack file the tree gained that the home does not have yet
    mkdirSync(join(resources, 'custom_nodes', 'onart_ops'), { recursive: true });
    writeFileSync(join(resources, 'custom_nodes', 'onart_ops', 'nobg.py'), '# the cut-out\n');
    await writeFakeEngineHome(home, await lockSha256(join(home, 'requirements.lock')));
    writeFileSync(join(home, 'launch.py'), '# the home\n');
    const options = comfySupervisorOptions(
      {
        dataDir,
        firstPort: 9341,
        onState: () => undefined,
        config: { paths: {}, loras: {} } as unknown as StudioConfig,
        layout: { mode, engineResources: resources, ownsEngineHome },
      } as unknown as Parameters<EngineSetupFactory>[0],
      {
        home,
        modelPaths: join(home, 'm.yaml'),
        lockSha256: await lockSha256(join(home, 'requirements.lock')),
        torch: { build: 'cu130', device: GPU_DEVICE },
      } as unknown as Parameters<typeof comfySupervisorOptions>[1],
    );
    return { home, beforeStart: options.beforeStart };
  };

  const startWith = async (mode: 'dev' | 'packaged', owns?: boolean): Promise<string> => {
    const { home, beforeStart } = await prepare(mode, owns);
    await beforeStart?.();
    return readFileSync(join(home, 'launch.py'), 'utf8');
  };

  const packFileOf = (mode: 'dev' | 'packaged'): string =>
    join(dataDir, `home-${mode}`, 'custom_nodes', 'onart_ops', 'nobg.py');

  it("leaves the main tree's engine files alone when a worktree's backend starts it", async () => {
    expect(await startWith('dev')).toBe('# the home\n');
    expect(existsSync(packFileOf('dev'))).toBe(false);
  });

  it("brings an installed app's engine files up to date", async () => {
    expect(await startWith('packaged')).toBe('# the tree\n');
  });

  it("brings the main tree's engine files, a pack file it lacks too, up to date when the repo's own backend starts it", async () => {
    expect(await startWith('dev', true)).toBe('# the tree\n');
    expect(readFileSync(packFileOf('dev'), 'utf8')).toBe('# the cut-out\n');
  });

  it('does not start an engine whose files were deleted by hand since the studio started', async () => {
    const { home, beforeStart } = await prepare('dev');
    rmSync(join(home, '.venv'), { recursive: true, force: true });

    await expect(beforeStart?.()).rejects.toMatchObject({ code: 'ENGINE_UNAVAILABLE' });
  });
});

/** The supervisor's options for an engine install whose torch check found `device`, over a config the test may replace. */
const supervisorFor = (
  device: typeof GPU_DEVICE | null,
  flags?: Parameters<typeof comfySupervisorOptions>[2],
) => {
  const state = { config: { paths: {}, loras: {} } as unknown as StudioConfig };
  const options = comfySupervisorOptions(
    {
      dataDir,
      firstPort: 9341,
      onState: () => undefined,
      log: pino({ level: 'silent' }),
      config: state.config,
      liveConfig: () => state.config,
    } as unknown as Parameters<EngineSetupFactory>[0],
    {
      home: dataDir,
      modelPaths: join(dataDir, 'm.yaml'),
      torch: { build: device === null ? 'cpu' : 'cu130', device },
    } as unknown as Parameters<typeof comfySupervisorOptions>[1],
    flags,
  );
  /** The flags of the next spawn: the supervisor asks for them at every start. */
  const spawnArgs = (): readonly string[] =>
    typeof options.extraArgs === 'function' ? options.extraArgs() : (options.extraArgs ?? []);
  return { state, spawnArgs };
};

describe('the ComfyUI supervisor’s flags', () => {
  it('runs the engine on the processor when the install’s torch saw no device', () => {
    expect(supervisorFor(null).spawnArgs()).toContain('--cpu');
    // on a card: the preview flags, then the classic loading flag (no DynamicVRAM, so loads are real)
    expect(supervisorFor(GPU_DEVICE).spawnArgs()).toEqual([
      ...COMFY_PREVIEW_ARGS,
      ...COMFY_CLASSIC_LOADING_ARGS,
    ]);
  });

  it('adds the user’s flags after its own at the next spawn, and leaves out one the engine no longer lists', () => {
    const flags = {
      known: parseEngineFlagNames(
        'parser.add_argument("--lowvram", action="store_true", help="a")\nparser.add_argument("--vram-headroom", type=float, help="b")',
      ),
      started: null,
    };
    const { state, spawnArgs } = supervisorFor(GPU_DEVICE, flags);

    state.config = {
      ...state.config,
      engine: { flags: ['--vram-headroom', '2', '--gone', '3'] },
    };

    expect(spawnArgs().slice(-2)).toEqual(['--vram-headroom', '2']);
    expect(spawnArgs()).not.toContain('--gone');
    expect(flags.started).toEqual(['--vram-headroom', '2']);
  });
});

describe('the ComfyUI driver’s preview method', () => {
  const JOB = { jobId: 'job_0000000001' } as unknown as EngineJob;
  /** What each job's model needs, as `models.list` would say it. */
  const decoders: Record<string, PreviewDecoderInfo | undefined> = {};
  const options = (config: StudioConfig) =>
    comfyEngineOptions(
      {
        dataDir,
        config,
        liveConfig: () => config,
        log: { child: () => ({ debug: () => undefined }) },
        previewDecoderOf: (job: string) => decoders[job],
      } as unknown as Parameters<EngineSetupFactory>[0],
      {} as EngineSupervisor,
    );

  it('asks for the plain method until «Чіткі превʼю» is on, and follows the switch with no restart', () => {
    const config = { previews: undefined } as unknown as StudioConfig;
    const driver = options(config);
    expect(driver.previewMethod?.(JOB)).toBe('latent2rgb');

    Object.assign(config, { previews: { sharp: true } });
    expect(driver.previewMethod?.(JOB)).toBe('taesd');

    Object.assign(config, { previews: {} });
    expect(driver.previewMethod?.(JOB)).toBe('latent2rgb');
  });

  it('gives a job the plain preview when the picked decoder is another family’s, or its model has no decoder; an unknown model runs as under «Авто»', () => {
    const config = {
      previews: { sharp: true, decoder: 'taesdxl_decoder.pth' },
    } as unknown as StudioConfig;
    const driver = options(config);
    decoders[JOB.jobId] = { name: 'taesdxl_decoder', from: 'engine' };
    expect(driver.previewMethod?.(JOB)).toBe('taesd');
    decoders[JOB.jobId] = { name: 'taef1_decoder', from: 'hint' };
    expect(driver.previewMethod?.(JOB)).toBe('latent2rgb');
    decoders[JOB.jobId] = { name: null, rgb: true, from: 'engine' };
    expect(driver.previewMethod?.(JOB)).toBe('latent2rgb');
    decoders[JOB.jobId] = undefined;
    expect(driver.previewMethod?.(JOB)).toBe('taesd');

    Object.assign(config, { previews: { sharp: true } }); // «Авто»: each model takes its own
    decoders[JOB.jobId] = { name: 'taef1_decoder', from: 'hint' };
    expect(driver.previewMethod?.(JOB)).toBe('taesd');
  });
});
