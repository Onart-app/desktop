import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { FRAME, job, PROJECT, WORKSPACE } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const QUEUE = {
  paused: true,
  running: null,
  queued: 2,
  waitingGpu: 0,
  llm: [],
  loaded: [],
  warming: null,
  waitingModel: 0,
  spell: null,
  turns: [],
};

describe('onart project', () => {
  it('lists the projects as an object', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/projects/list': () => [PROJECT] }));
    const { exitCode, json, stderr } = await gen(['project', 'list'], { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(json).toEqual({ projects: [{ ...PROJECT, workspace: 'Main' }] });
    expect(stderr).toMatch(/demo \(Main\)/);
  });

  it('says which project lost its folder', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/projects/list': () => [{ ...PROJECT, folderMissing: true }] }),
    );
    const { json } = await gen(['project', 'list'], { ONART_URL: url });
    expect(json).toMatchObject({ projects: [{ slug: PROJECT.slug, folderMissing: true }] });
  });

  it('adds a project, translating a WSL root to its Windows form', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/projects/add': () => PROJECT }));
    const { exitCode, json } = await gen(
      ['project', 'add', 'demo', '--root', '/mnt/e/out/demo', '--model', 'qwen-image-2.1'],
      { ONART_URL: url },
    );
    expect(exitCode).toBe(0);
    expect(json).toEqual({ ...PROJECT, runModel: 'qwen-image-2.1' });
    expect(inputsOf('/rpc/projects/add')).toEqual([
      { slug: 'demo', outputRoot: 'E:\\out\\demo', defaultModel: 'qwen-image-2.1' },
    ]);
  });

  it('refuses a bad slug or root before calling, and passes the studio refusal on', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/add': () => appError('INVALID_INPUT', 400, 'The root is a model folder'),
      }),
    );
    for (const argv of [
      ['project', 'add', 'Bad Slug', '--root', 'E:\\out'],
      ['project', 'add', 'ok', '--root', '\\\\server\\share\\x'],
    ]) {
      const { exitCode } = await gen(argv, { ONART_URL: url });
      expect(exitCode, argv.join(' ')).toBe(1);
    }
    expect(inputsOf('/rpc/projects/add')).toEqual([]);

    const refused = await gen(['project', 'add', 'ok', '--root', 'E:\\models'], { ONART_URL: url });
    expect(refused.exitCode).toBe(1);
    expect(refused.json).toMatchObject({ error: { message: 'The root is a model folder' } });
  });
});

describe('onart workspace', () => {
  const WORK = { ...WORKSPACE, id: 'wsp_0000000001', name: 'Work', position: 1 } as const;

  it('lists the workspaces and adds one', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/workspaces/list': () => [WORKSPACE, WORK],
        '/rpc/workspaces/add': () => WORK,
      }),
    );

    expect((await gen(['workspace', 'list'], { ONART_URL: url })).json).toEqual({
      workspaces: [WORKSPACE, WORK],
    });
    expect((await gen(['workspace', 'add', 'Work'], { ONART_URL: url })).json).toEqual(WORK);
    expect(inputsOf('/rpc/workspaces/add')).toEqual([{ name: 'Work' }]);
  });

  it('adds a project to the workspace named in any letter case, and moves one', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/workspaces/list': () => [WORKSPACE, WORK],
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/projects/add': () => ({ ...PROJECT, workspaceId: WORK.id }),
        '/rpc/workspaces/moveProject': () => ({ ...PROJECT, workspaceId: WORK.id }),
      }),
    );

    await gen(['project', 'add', 'demo', '--root', 'E:\\out', '--workspace', 'WORK'], {
      ONART_URL: url,
    });
    expect(inputsOf('/rpc/projects/add')).toEqual([
      { slug: 'demo', outputRoot: 'E:\\out', workspaceId: WORK.id },
    ]);
    const moved = await gen(['project', 'move', 'demo', '--workspace', 'Work'], { ONART_URL: url });
    expect(moved.exitCode).toBe(0);
    expect(inputsOf('/rpc/workspaces/moveProject')).toEqual([
      { projectId: PROJECT.id, workspaceId: WORK.id },
    ]);
  });

  it('names the workspaces there are when the named one is not, and sends nothing', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/projects/list': () => [PROJECT] }));

    const missing = await gen(['project', 'move', 'demo', '--workspace', 'Missing'], {
      ONART_URL: url,
    });

    expect(missing.exitCode).toBe(1);
    expect(missing.json).toMatchObject({
      error: { code: 'NOT_FOUND', message: expect.stringContaining('Main') as unknown },
    });
    expect(inputsOf('/rpc/workspaces/moveProject')).toEqual([]);
  });
});

describe('onart jobs', () => {
  it('lists with the filters the options name; --active is the five live states', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/jobs/list': () => [job()] }));
    const { json } = await gen(
      ['jobs', '--turn', 'trn_0123456789', '--state', 'done', '--state', 'failed', '--limit', '5'],
      { ONART_URL: url },
    );
    expect(json).toEqual({ jobs: [job()] });
    await gen(['jobs', '--active'], { ONART_URL: url });
    expect(inputsOf('/rpc/jobs/list')).toEqual([
      { turnId: 'trn_0123456789', states: ['done', 'failed'], limit: 5 },
      { states: ['queued', 'waiting_gpu', 'waiting_model', 'starting', 'running'] },
    ]);
  });

  it('shows one job by id, and refuses a bad id or state', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/jobs/get': () => job() }));
    const one = await gen(['jobs', 'job_0123456789'], { ONART_URL: url });
    expect(one.json).toEqual({ jobs: [job()] });
    expect(inputsOf('/rpc/jobs/get')).toEqual([{ id: 'job_0123456789' }]);

    for (const argv of [
      ['jobs', 'nope'],
      ['jobs', '--state', 'sleeping'],
      ['jobs', '--turn', 'x'],
    ]) {
      const { exitCode } = await gen(argv, { ONART_URL: url });
      expect(exitCode, argv.join(' ')).toBe(1);
    }
  });
});

describe('onart wait', () => {
  it('follows an earlier turn to its frames, and refuses a bad or unknown turn', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/jobs/list': (input) =>
          (input as { turnId: string }).turnId === 'trn_0123456789' ? [job()] : [],
        '/rpc/frames/get': () => FRAME,
      }),
    );
    const done = await gen(['wait', 'trn_0123456789'], { ONART_URL: url });
    expect(done.exitCode).toBe(0);
    expect(done.json).toMatchObject({ turnId: 'trn_0123456789', frames: [{ id: FRAME.id }] });

    expect((await gen(['wait', 'job_0123456789'], { ONART_URL: url })).exitCode).toBe(1);
    const unknown = await gen(['wait', 'trn_zzzzzzzzzz'], { ONART_URL: url });
    expect(unknown.exitCode).toBe(1);
    expect(unknown.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});

describe('onart cancel', () => {
  it('cancels a job or a turn by the prefix of its id', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/jobs/cancel': () => ({ cancelled: ['job_0123456789'] }) }),
    );
    const byJob = await gen(['cancel', 'job_0123456789'], { ONART_URL: url });
    expect(byJob.json).toEqual({ cancelled: ['job_0123456789'] });
    await gen(['cancel', 'trn_0123456789'], { ONART_URL: url });
    expect(inputsOf('/rpc/jobs/cancel')).toEqual([
      { id: 'job_0123456789' },
      { turnId: 'trn_0123456789' },
    ]);
  });

  it('exits 1 for a bad id or an unknown job, and says so for a finished one', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/jobs/cancel': (input) =>
          (input as { id?: string }).id === 'job_zzzzzzzzzz'
            ? appError('NOT_FOUND', 404, 'No job job_zzzzzzzzzz')
            : { cancelled: [] },
      }),
    );
    expect((await gen(['cancel', 'frm_0123456789'], { ONART_URL: url })).exitCode).toBe(1);
    expect((await gen(['cancel', 'job_zzzzzzzzzz'], { ONART_URL: url })).exitCode).toBe(1);
    const finished = await gen(['cancel', 'job_0123456789'], { ONART_URL: url });
    expect(finished.exitCode).toBe(0);
    expect(finished.stderr).toMatch(/nothing to cancel/);
  });
});

describe('onart pause / resume / free', () => {
  it('prints the queue status after a pause and a resume', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/queue/pause': () => QUEUE,
        '/rpc/queue/resume': () => ({ ...QUEUE, paused: false }),
      }),
    );
    expect((await gen(['pause'], { ONART_URL: url })).json).toEqual(QUEUE);
    const resumed = await gen(['resume'], { ONART_URL: url });
    expect(resumed.json).toEqual({ ...QUEUE, paused: false });
    expect(resumed.stderr).toMatch(/queue running/);
  });

  it('parses a status that lists calls to the local LLM, and one from a studio that has none', async () => {
    const task = {
      id: 'llm_0123456789',
      kind: 'prompt',
      state: 'waiting',
      label: 'make it warmer',
      author: 'agent',
      createdAt: '2026-10-18T10:00:00.000Z',
    };
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/queue/pause': () => ({ ...QUEUE, llm: [task] }),
        // an older studio answers no `llm` at all
        '/rpc/queue/resume': () => ({ paused: false, running: null, queued: 2, waitingGpu: 0 }),
      }),
    );
    expect((await gen(['pause'], { ONART_URL: url })).json).toEqual({ ...QUEUE, llm: [task] });
    const resumed = await gen(['resume'], { ONART_URL: url });
    expect(resumed.json).toEqual({ ...QUEUE, paused: false });
    expect(resumed.exitCode).toBe(0);
  });

  it('frees the models, or with --stop stops the engine', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/system/free': () => ({ freed: ['qwen-image-2.1'] }),
        '/rpc/system/stopEngine': () => ({ stopped: ['comfy'] }),
      }),
    );
    const freed = await gen(['free'], { ONART_URL: url });
    expect(freed.json).toEqual({ freed: ['qwen-image-2.1'] });
    expect(freed.stderr).toMatch(/freed qwen-image-2.1/);
    const stopped = await gen(['free', '--stop'], { ONART_URL: url });
    expect(stopped.json).toEqual({ stopped: ['comfy'] });
  });

  it('starts the engine with no job', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/system/startEngine': () => ({ started: ['comfy'] }) }),
    );
    const started = await gen(['start-engine'], { ONART_URL: url });
    expect(started.json).toEqual({ started: ['comfy'] });
    expect(started.stderr).toMatch(/started comfy/);
  });

  it('reports a busy queue (CONFLICT) as exit 1', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/system/free': () => appError('CONFLICT', 409, 'pause the queue first'),
      }),
    );
    const { exitCode, json } = await gen(['free'], { ONART_URL: url });
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'CONFLICT' } });
  });
});

describe('onart loras', () => {
  const LORA = {
    name: 'style\\ink.safetensors',
    sha256: null,
    sizeBytes: 10,
    modifiedAt: '2026-10-16T10:00:00.000Z',
    path: {
      win: 'C:\\m\\loras\\style\\ink.safetensors',
      wsl: '/mnt/c/m/loras/style/ink.safetensors',
    },
    compatibility: 'compatible',
    triggerWords: [],
    label: 'ink',
    triggerSource: null,
  };

  it('lists the catalog for a model as an object and counts the compatible ones', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/loras/list': () => [LORA] }));

    const { exitCode, json, stderr } = await gen(['loras', '--model', 'qwen-image-2.1'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(0);
    expect(json).toEqual({ loras: [LORA] });
    expect(stderr).toMatch(/1 LoRA\(s\), 1 compatible with qwen-image-2.1/);
    expect(inputsOf('/rpc/loras/list')).toEqual([{ model: 'qwen-image-2.1' }]);
  });

  it('lists without a model when none is given, and refuses a bad model id before calling', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/loras/list': () => [] }));

    const all = await gen(['loras'], { ONART_URL: url });
    const bad = await gen(['loras', '--model', 'Not A Model'], { ONART_URL: url });

    expect(all.json).toEqual({ loras: [] });
    expect(inputsOf('/rpc/loras/list')).toEqual([{}]);
    expect(bad.exitCode).toBe(1);
    expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });

  it('passes an unknown model on as exit 1', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/loras/list': () => appError('NOT_FOUND', 404, 'No model nope') }),
    );

    const { exitCode, json } = await gen(['loras', '--model', 'nope'], { ONART_URL: url });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});

describe('onart llm', () => {
  const PARAMS = {
    context: 8192,
    temperature: 0.7,
    topP: 0.8,
    topK: 20,
    minP: 0,
    presencePenalty: 1,
  };
  const QWEN = {
    id: 'Qwen3.5-4B-Q6_K.gguf',
    name: 'Qwen3.5-4B',
    quant: 'Q6_K',
    bytes: 3_500_000_000,
    vision: true,
    profile: 'qwen35',
    recommended: PARAMS,
    overrides: {},
    effective: PARAMS,
    needMb: 4800,
    fit: 'full',
    contexts: [4096, 8192, 16_384, 32_768],
    readOnly: false,
  };
  const SERVER = {
    source: 'studio',
    state: 'ready',
    model: QWEN.id,
    device: 'gpu',
    port: 9250,
    since: '2026-10-19T10:00:00.000Z',
  };
  const settings = (llm: object) => ({
    llm: { baseUrl: 'http://127.0.0.1:8080/v1', apiKeySet: false, temperature: 0.4, ...llm },
    network: { allowedHosts: [], lan: true, port: 9240 },
    paths: {},
    devices: { textEncoder: {} },
    models: { variants: {} },
    pathsInForce: { engine: 'E:\\engine', gallery: 'E:\\gallery' },
    networkInForce: { lan: true, port: 9240, phoneUrls: [], pinned: false },
  });

  it('prints the server and the active model', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/llm/server': () => SERVER,
        '/rpc/llm/installed': () => ({ models: [QWEN], folder: 'E:\\models\\llm' }),
        '/rpc/settings/get': () =>
          settings({ source: 'studio', local: { active: QWEN.id, models: {} } }),
      }),
    );

    const { exitCode, json, stderr } = await gen(['llm'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toEqual({ server: SERVER, active: QWEN });
    expect(stderr).toMatch(/Qwen3\.5-4B Q6_K: ready/);
  });

  it('says so when the helper is an external server, and when nothing is picked', async () => {
    const external = await fakeStudio(
      studioRoutes({
        '/rpc/llm/server': () => ({ ...SERVER, source: 'external', state: 'stopped' }),
        '/rpc/llm/installed': () => ({ models: [QWEN] }),
        '/rpc/settings/get': () => settings({ source: 'external' }),
      }),
    );
    const outside = await gen(['llm'], { ONART_URL: external });
    expect(outside.json).toMatchObject({ server: { source: 'external' }, active: null });
    expect(outside.stderr).toMatch(/external server \(http:\/\/127\.0\.0\.1:8080\/v1\)/);

    await stopFakeStudio();
    const none = await fakeStudio(
      studioRoutes({
        '/rpc/llm/server': () => ({ source: 'studio', state: 'no-model', since: SERVER.since }),
        '/rpc/llm/installed': () => ({ models: [] }),
        '/rpc/settings/get': () => settings({ source: 'studio', local: { models: {} } }),
      }),
    );
    const empty = await gen(['llm'], { ONART_URL: none });
    expect(empty.json).toMatchObject({ server: { state: 'no-model' }, active: null });
    expect(empty.stderr).toMatch(/no model picked/);
  });

  it('restarts the server and prints where it stands, or exits 1 for an external one', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/llm/restart': () => ({ ...SERVER, state: 'starting' }) }),
    );
    const { exitCode, json, stderr } = await gen(['llm', 'restart'], { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(json).toEqual({ server: { ...SERVER, state: 'starting' } });
    expect(stderr).toMatch(/restart queued, the server is starting/);

    await stopFakeStudio();
    const external = await fakeStudio(
      studioRoutes({
        '/rpc/llm/restart': () => appError('CONFLICT', 409, 'The helper uses an external server'),
      }),
    );
    const refused = await gen(['llm', 'restart'], { ONART_URL: external });
    expect(refused.exitCode).toBe(1);
    expect(refused.json).toMatchObject({ error: { code: 'CONFLICT' } });
  });
});
