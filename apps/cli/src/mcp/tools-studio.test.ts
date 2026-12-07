import { afterEach, describe, expect, it } from 'vitest';

import { CLIENT_HEADER } from '@onart/contracts';

import {
  fakeStudio,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { promptTexts } from '../testing/fixtures.ts';
import { STUDIO_FIELDS, runStudio } from './tools/studio.ts';
import { createProgress } from './progress.ts';
import { testTool } from './testing/tool-context.ts';

import type { ProgressUpdate } from './progress.ts';

afterEach(stopFakeStudio);

const QUEUE = {
  paused: true,
  running: null,
  queued: 2,
  waitingGpu: 0,
  llm: [],
  loaded: [],
  warming: null,
};
const STATUS = {
  version: '0.0.0',
  startedAt: '2026-10-16T10:00:00.000Z',
  engine: { kind: 'comfy', state: 'stopped', model: null },
  queue: QUEUE,
  gpu: null,
  memory: { totalMb: 65_536, freeMb: 24_000 },
  disks: [],
};

const KEY = 'diffusion:0123456789abcdef';

const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/system/status': () => STATUS,
      '/rpc/queue/pause': () => QUEUE,
      '/rpc/queue/resume': () => ({ ...QUEUE, paused: false }),
      '/rpc/system/free': () => ({ freed: ['qwen-image-2.1'] }),
      '/rpc/system/stopEngine': () => ({ stopped: ['comfy'] }),
      '/rpc/system/startEngine': () => ({ started: ['comfy'] }),
      '/rpc/memory/load': () => ({ started: [KEY], refused: [] }),
      '/rpc/memory/unload': () => ({ started: [KEY], refused: [] }),
      '/rpc/memory/status': () => ({
        at: '2026-10-24T10:00:00.000Z',
        gpu: null,
        ram: null,
        cpuLoadPct: null,
        engine: null,
        parts: [],
        lane: null,
        autoLoad: { diffusion: false, aux: false, llm: false },
      }),
    }),
  );

describe('studio', () => {
  it('answers status by default with system.status as it is, as the mcp client', async () => {
    const { tool } = testTool(await studio());
    expect(await runStudio({}, tool)).toMatchObject({ exitCode: 0, result: STATUS });
    expect(seen[0]?.url).toBe('/rpc/system/status');
    expect(seen[0]?.headers[CLIENT_HEADER]).toBe('mcp');
  });

  it('answers hardware like onart hardware: the last read, or with refresh a fresh one', async () => {
    const report = {
      build: 'cpu',
      tier: 'none',
      budgetMb: null,
      device: null,
      warnings: [],
      facts: null,
      models: [],
    };
    const { tool } = testTool(
      await fakeStudio(studioRoutes({ '/rpc/system/hardware': () => report })),
    );

    expect(await runStudio({ action: 'hardware' }, tool)).toMatchObject({
      exitCode: 0,
      result: report,
    });
    await runStudio({ action: 'hardware', refresh: true }, tool);

    expect(inputsOf('/rpc/system/hardware')).toEqual([undefined, { refresh: true }]);
  });

  it('answers environment like onart environment', async () => {
    const status = { state: 'not-installed' };
    const { tool } = testTool(
      await fakeStudio(studioRoutes({ '/rpc/environment/status': () => status })),
    );

    expect(await runStudio({ action: 'environment' }, tool)).toMatchObject({
      exitCode: 0,
      result: status,
    });
  });

  it('starts the engine update with environment and update, answering the status of the run', async () => {
    const installing = {
      state: 'installing',
      step: 'preflight',
      index: 0,
      total: 0,
      label: 'starting',
    };
    const { tool } = testTool(
      await fakeStudio(studioRoutes({ '/rpc/environment/sync': () => installing })),
    );
    expect(await runStudio({ action: 'environment', update: true }, tool)).toMatchObject({
      exitCode: 0,
      result: installing,
    });
  });
  it('updates llama.cpp with environment, update and engine llama: the download when none is there, else the update, as the window’s buttons do', async () => {
    const running = {
      state: 'installed',
      version: 'v0.44.2',
      lock: 'a'.repeat(64),
      llama: { state: 'updating', step: 'download', index: 1, total: 4, to: 12327 },
    };
    let llama: unknown = { state: 'not-supplied', pinned: 12327 };
    const { tool } = testTool(
      await fakeStudio(
        studioRoutes({
          '/rpc/environment/status': () => ({ ...running, llama }),
          '/rpc/environment/install': () => running,
          '/rpc/environment/sync': () => running,
        }),
      ),
    );

    await runStudio({ action: 'environment', update: true, engine: 'llama' }, tool);
    llama = { state: 'supplied', build: 11620, update: true, pinned: 12327 };
    expect(
      await runStudio({ action: 'environment', update: true, engine: 'llama' }, tool),
    ).toMatchObject({ exitCode: 0, result: { llama: { state: 'updating' } } });

    expect(inputsOf('/rpc/environment/install')).toEqual([{ engine: 'llama' }]);
    expect(inputsOf('/rpc/environment/sync')).toEqual([{ engine: 'llama' }]);
  });

  it('pauses and resumes the queue like onart pause and onart resume', async () => {
    const { tool } = testTool(await studio());
    expect(await runStudio({ action: 'pause' }, tool)).toMatchObject({ result: { paused: true } });
    expect(await runStudio({ action: 'resume' }, tool)).toMatchObject({
      result: { paused: false },
    });
  });

  it('frees the models, or with stop the engine', async () => {
    const { tool } = testTool(await studio());
    expect(await runStudio({ action: 'free' }, tool)).toMatchObject({
      result: { freed: ['qwen-image-2.1'] },
    });
    expect(await runStudio({ action: 'free', stop: true }, tool)).toMatchObject({
      result: { stopped: ['comfy'] },
    });
    expect(inputsOf('/rpc/system/stopEngine')).toHaveLength(1);
    expect(await runStudio({ action: 'start_engine' }, tool)).toMatchObject({
      result: { started: ['comfy'] },
    });
    expect(inputsOf('/rpc/system/startEngine')).toHaveLength(1);
  });

  it('loads a model like onart load and answers the act as it is', async () => {
    const { tool } = testTool(await studio());
    expect(await runStudio({ action: 'load', model: 'qwen-image-2.1' }, tool)).toMatchObject({
      exitCode: 0,
      result: { started: [KEY], refused: [] },
    });
    expect(inputsOf('/rpc/memory/load')).toEqual([{ targets: [{ model: 'qwen-image-2.1' }] }]);
  });

  it('reports progress before a waiting load or unload, so the client keeps its call alive, and not for an act with no wait', async () => {
    const url = await studio();
    const updates: ProgressUpdate[] = [];
    const progress = createProgress({ send: (update) => void updates.push(update) });
    const { tool } = testTool(url, { progress });
    await runStudio({ action: 'unload', model: 'qwen-image-2.1' }, tool);
    expect(updates).toEqual([]);
    await runStudio({ action: 'unload', model: 'qwen-image-2.1', wait: true }, tool);
    progress.stop();
    expect(updates.map((update) => update.message)).toEqual(['waiting for the parts to land']);
  });

  it('unloads a model with wait like onart unload --wait: the act is followed until the part has left memory', async () => {
    const { tool } = testTool(await studio());
    expect(
      await runStudio({ action: 'unload', model: 'qwen-image-2.1', wait: true }, tool),
    ).toMatchObject({ exitCode: 0, result: { started: [KEY], parts: [] } });
    expect(inputsOf('/rpc/memory/unload')).toEqual([
      { targets: [{ model: 'qwen-image-2.1' }], to: 'none' },
    ]);
  });

  it('refuses a field outside its action before any call, for every row', async () => {
    const { tool } = testTool(await studio());
    const all = ['stop', 'refresh'];
    for (const [action, row] of Object.entries(STUDIO_FIELDS)) {
      for (const field of all.filter((one) => !(row.optional ?? []).includes(one))) {
        const outcome = await runStudio({ action: action as 'status', [field]: true }, tool);
        expect(outcome, `${action} ${field}`).toMatchObject({
          exitCode: 1,
          error: { code: 'INVALID_INPUT' },
        });
      }
    }
    expect(seen).toHaveLength(0);
  });

  it('ends at once when the call is cancelled, without touching the queue', async () => {
    const { tool, cancel } = testTool(await fakeStudio(() => undefined));
    const running = runStudio({}, tool);
    cancel(new Error('cancelled'));
    await expect(running).rejects.toThrow();
  });
});

describe('studio {action: prompts}', () => {
  it('reads a mode and sets it, a route and a workspace’s profile with settings.set', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/settings/prompts': () => promptTexts('standard', { departures: ['edit'] }),
        '/rpc/settings/get': () => ({
          llm: { baseUrl: 'http://127.0.0.1:8080/v1', apiKeySet: false, temperature: 0.4 },
          network: { allowedHosts: [], lan: true, port: 9240 },
          paths: {},
          devices: { textEncoder: {} },
          models: { variants: {} },
          pathsInForce: { engine: 'E:\\engine', gallery: 'E:\\gallery' },
          networkInForce: { lan: true, port: 9240, phoneUrls: [], pinned: false },
          prompts: { profiles: { prp_abcdefghjk: { name: 'Mascot style' } } },
        }),
        '/rpc/settings/set': () => ({
          llm: { baseUrl: 'http://127.0.0.1:8080/v1', apiKeySet: false, temperature: 0.4 },
          network: { allowedHosts: [], lan: true, port: 9240 },
          paths: {},
          devices: { textEncoder: {} },
          models: { variants: {} },
        }),
      }),
    );
    const { tool } = testTool(url);

    const read = await runStudio({ action: 'prompts', mode: 'edit' }, tool);
    const set = await runStudio(
      { action: 'prompts', mode: 'edit', text: 'mine', profile: 'Mascot style' },
      tool,
    );
    const route = await runStudio({ action: 'prompts', route: ['remove=on'] }, tool);
    const stray = await runStudio({ action: 'status', text: 'x' }, tool);

    expect(read).toMatchObject({ exitCode: 0, result: { mode: 'edit', source: 'departure' } });
    expect([set.exitCode, route.exitCode]).toEqual([0, 0]);
    expect(inputsOf('/rpc/settings/set')).toEqual([
      { prompts: { profiles: { prp_abcdefghjk: { edit: 'mine' } } } },
      { prompts: { profiles: { standard: { routes: { remove: true } } } } },
    ]);
    expect(stray).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });
});
