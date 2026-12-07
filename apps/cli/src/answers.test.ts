import { ModelInfoSchema } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { shapeAnswer } from './answers.ts';
import { commentWith } from './frame-gallery.ts';
import { settingValue } from './settings-commands.ts';
import {
  appError,
  fakeStudio,
  gen,
  genShort,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { FRAME, job, PROFILE_MODEL, PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

import type { CliOutcome } from './studio-call.ts';

afterEach(stopFakeStudio);

const outcome = (result: object): CliOutcome => ({ exitCode: 0, result, note: '' });

describe('the short answers', () => {
  it('keeps what an agent acts on of a finished run, in one path form, and --full keeps all of it', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': () => SUBMITTED,
        '/rpc/jobs/list': () => [job({ state: 'done' })],
        '/rpc/frames/get': () => FRAME,
      }),
    );
    const run = ['run', '--project', 'demo', '--prompt', 'a coin', '--wait'];

    const short = await genShort(run, { ONART_URL: url });
    const full = await genShort(['--full', ...run], { ONART_URL: url });

    expect(short.json).toEqual({
      turnId: SUBMITTED.turnId,
      warnings: ['a warning'],
      frames: [
        {
          id: FRAME.id,
          file: 'E:\\out\\main\\coin_qwen21_s7.png',
          seed: 7,
          width: 1024,
          height: 1024,
        },
      ],
    });
    expect(full.json).toMatchObject({ jobs: [{ id: 'job_0123456789' }], frames: [{ files: {} }] });
  });

  it('counts the work waiting, names the parts in memory only, and leaves a failure alone', () => {
    const queue = { paused: false, running: null, queued: 1, waitingGpu: 2, waitingModel: 1 };
    const engine = { kind: 'comfy', state: 'ready', model: null };
    const status = shapeAnswer(outcome({ queue, engine, gpu: null, maintenance: null }), {
      path: 'status',
      args: [],
      opts: {},
      wsl: false,
    });
    expect(status).toMatchObject({
      result: { running: true, engine: 'ready', queue: { queued: 4 } },
    });

    const stopped = shapeAnswer(
      outcome({
        queue,
        engine: {
          kind: 'comfy',
          state: 'stopped',
          model: null,
          message: 'missing E:\\engine\\install.json now',
        },
      }),
      { path: 'status', args: [], opts: {}, wsl: false },
    );
    expect(JSON.stringify(stopped)).not.toContain('engine\\\\install');

    const settings = shapeAnswer(outcome({ 'llm.baseUrl': 'http://x', 'paths.gallery': 'E:\\g' }), {
      path: 'settings',
      args: [],
      opts: {},
      wsl: false,
    });
    expect(settings).toMatchObject({ result: { 'llm.baseUrl': 'http://x' } });
    expect(JSON.stringify(settings)).not.toContain('paths.');

    const part = (state: string) => ({ models: ['m'], role: 'unet', state, vramMb: 100 });
    const memory = shapeAnswer(outcome({ parts: [part('absent'), part('loaded')] }), {
      path: 'memory',
      args: [],
      opts: {},
      wsl: false,
    });
    expect(memory).toMatchObject({ result: { parts: [{ model: 'm', state: 'loaded', mb: 100 }] } });

    const failure: CliOutcome = { exitCode: 1, error: { code: 'NOT_FOUND', message: 'no' } };
    expect(shapeAnswer(failure, { path: 'status', args: [], opts: {}, wsl: false })).toBe(failure);
  });
});

describe('the queue and sheet answers', () => {
  const resultOf = (answer: CliOutcome): unknown => ('error' in answer ? undefined : answer.result);
  const run = (path: string, opts: Record<string, unknown> = {}, args: string[] = []) => ({
    path,
    args,
    opts,
    wsl: true,
  });

  it('shows the 20 newest jobs with the active ones first, a hold as three facts and a sheet as one file', () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      job({
        id: `job_${String(index).padStart(10, '0')}`,
        state: index === 25 ? 'running' : 'done',
      }),
    );
    const shown = resultOf(shapeAnswer(outcome({ jobs: many }), run('jobs'))) as {
      jobs: { id: string; state: string }[];
      cut: number;
    };
    expect(shown.jobs).toHaveLength(20);
    expect(shown.jobs[0]).toMatchObject({ id: 'job_0000000025', state: 'running' });
    expect(shown.cut).toBe(10);
    // a load reads apart from sampling: the phase, the node's class and the step, as the long answer has them
    const loading = job({
      state: 'running',
      progress: { phase: 'loading', nodeType: 'UNETLoader' },
    });
    const sampling = job({
      state: 'running',
      progress: { phase: 'running', nodeType: 'KSampler', step: 3, steps: 10 },
    });
    const rowsOf = resultOf(shapeAnswer(outcome({ jobs: [loading, sampling] }), run('jobs'))) as {
      jobs: { progress: unknown }[];
    };
    expect(rowsOf.jobs.map((row) => row.progress)).toEqual([
      { phase: 'loading', nodeType: 'UNETLoader' },
      { phase: 'running', nodeType: 'KSampler', step: 3, steps: 10 },
    ]);
    const asked = resultOf(shapeAnswer(outcome({ jobs: many }), run('jobs', { limit: 30 })));
    expect((asked as { jobs: unknown[] }).jobs).toHaveLength(30);

    const queue = {
      paused: true,
      running: null,
      queued: 1,
      waitingGpu: 2,
      waitingModel: 0,
      llm: [],
    };
    expect(resultOf(shapeAnswer(outcome(queue), run('pause')))).toEqual({
      paused: true,
      queued: 3,
    });
    const path = { win: 'E:\\s\\a.png', wsl: '/mnt/e/s/a.png' };
    expect(resultOf(shapeAnswer(outcome({ path }), run('sheet')))).toEqual({
      file: '/mnt/e/s/a.png',
    });
  });
});

describe('onart frames comment', () => {
  it('adds a line under the words already there, and replaces them only when told to', async () => {
    expect(commentWith('his words', 'mine', false)).toBe('his words\nmine');
    expect(commentWith('his words\nmine', 'mine', false)).toBe('his words\nmine');
    expect(commentWith(null, 'mine', false)).toBe('mine');
    expect(commentWith('his words', 'mine', true)).toBe('mine');

    const url = await fakeStudio(
      studioRoutes({
        '/rpc/frames/get': () => ({ ...FRAME, comment: 'his words' }),
        '/rpc/frames/comment': () => FRAME,
      }),
    );
    await gen(['frames', 'comment', FRAME.id, 'mine'], { ONART_URL: url });
    await gen(['frames', 'comment', FRAME.id, 'new', '--replace'], { ONART_URL: url });
    expect(inputsOf('/rpc/frames/comment')).toEqual([
      { id: FRAME.id, comment: 'his words\nmine', author: 'agent:cli' },
      { id: FRAME.id, comment: 'new', author: 'agent:cli' },
    ]);
  });
});

describe('onart frames purge', () => {
  it('asks nothing of the studio without --yes, and deletes with it', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/frames/purge': () => ({ purged: 1, ids: [FRAME.id] }) }),
    );

    const refused = await gen(['frames', 'purge', FRAME.id], { ONART_URL: url });
    expect(refused.exitCode).toBe(1);
    expect(seen).toHaveLength(0);

    const done = await genShort(['frames', 'purge', FRAME.id, '--yes'], { ONART_URL: url });
    expect(done.json).toEqual({ purged: 1 });
    expect(inputsOf('/rpc/frames/purge')).toEqual([{ ids: [FRAME.id] }]);
  });
});

describe('onart frames list', () => {
  it('gives a page and the command for the next one', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/frames/list': () => ({ items: [{ ...FRAME, vote: 'like' }], nextCursor: 'abc' }),
      }),
    );
    const { json } = await genShort(
      ['frames', 'list', '--project', PROJECT.slug, '--vote', 'like'],
      { ONART_URL: url },
    );
    expect(inputsOf('/rpc/frames/list')).toEqual([
      { projectId: PROJECT.id, vote: 'like', limit: 30 },
    ]);
    expect(json).toMatchObject({
      frames: [{ id: FRAME.id, vote: 'like' }],
      next: `onart frames list --project ${PROJECT.slug} --vote like --cursor abc`,
    });
  });
});

describe('onart settings', () => {
  it('turns a dotted key and a JSON value into the section patch, and never prints a secret', async () => {
    expect(settingValue('true')).toBe(true);
    expect(settingValue('["a"]')).toEqual(['a']);
    expect(settingValue('http://x')).toBe('http://x');

    const url = await fakeStudio(
      studioRoutes({
        '/rpc/settings/set': () => ({
          llm: { baseUrl: 'http://127.0.0.1:8080/v1', apiKeySet: true, temperature: 0.4 },
          network: { allowedHosts: [], lan: true, port: 9240 },
          paths: {},
          devices: { textEncoder: {} },
          models: { variants: {} },
        }),
      }),
    );
    const set = await gen(['settings', 'set', 'llm.local.active', 'q.gguf'], { ONART_URL: url });
    const key = await gen(['settings', 'set', 'llm.apiKey', 'secret'], { ONART_URL: url });
    expect(inputsOf('/rpc/settings/set')).toEqual([
      { llm: { local: { active: 'q.gguf' } } },
      { llm: { apiKey: 'secret' } },
    ]);
    expect(set.exitCode).toBe(0);
    expect(JSON.stringify(key.json)).not.toContain('secret');
  });
});

/** A painted detail area's own bounds, as `prompt.detail` answers them. */
const AREA = { x: 10, y: 20, width: 200, height: 300 };

describe('onart run --refine', () => {
  const model = ModelInfoSchema.parse({
    ...PROFILE_MODEL,
    modes: [
      ...PROFILE_MODEL.modes,
      { name: 'img2img', label: 'I2I', inputs: { refs: null, init: true, mask: false } },
    ],
    profiles: [
      ...PROFILE_MODEL.profiles,
      { name: 'detail', label: 'Detail', longSide: 2048, steps: 30, cfg: 1, cfgWithNegative: 2 },
    ],
  });
  const refineStudio = () =>
    fakeStudio(
      studioRoutes({
        '/rpc/frames/get': () => FRAME,
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/models/list': () => [model],
        '/rpc/generate/submit': () => SUBMITTED,
        '/rpc/prompt/detail': () => ({ areas: [{ bounds: AREA, positive: 'a red car' }] }),
      }),
    );

  it('sends the request the window’s detail areas send: the frame, its mask, the strength, as a version', async () => {
    const url = await refineStudio();
    const args = ['--refine', FRAME.id, '--mask', 'ast_0000000002', '--detail-strength'];

    const { exitCode } = await gen(['run', ...args, '0.5'], { ONART_URL: url });
    const refused = await gen(['run', ...args, '0.9'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(refused.exitCode).toBe(1);
    expect(inputsOf('/rpc/generate/submit')).toEqual([
      expect.objectContaining({
        mode: 'img2img',
        init: FRAME.id,
        mask: 'ast_0000000002',
        detail: { strength: 0.5, areas: [{ bounds: AREA, prompt: 'a red car' }] },
        asVersion: true,
        seeds: [7],
        prompt: 'a coin',
      }),
    ]);
  });

  it('asks the assistant for each area’s prompt steered by --detail-brief, and --detail-prompt sends one text and asks none', async () => {
    const url = await refineStudio();
    const mask = ['--mask', 'ast_0000000002'];

    await gen(['run', '--refine', FRAME.id, ...mask, '--detail-brief', 'fix the cars'], {
      ONART_URL: url,
    });
    const own = await gen(['run', '--refine', FRAME.id, ...mask, '--detail-prompt', 'a street'], {
      ONART_URL: url,
    });
    const both = await gen(
      ['run', '--refine', FRAME.id, ...mask, '--detail-prompt', 'a', '--detail-brief', 'b'],
      { ONART_URL: url },
    );

    expect(inputsOf('/rpc/prompt/detail')).toEqual([
      {
        frameId: FRAME.id,
        mask: 'ast_0000000002',
        projectId: FRAME.projectId,
        instruction: 'fix the cars',
      },
    ]);
    expect(own.exitCode).toBe(0);
    expect(both.exitCode).toBe(1);
    expect(inputsOf('/rpc/generate/submit')).toEqual([
      expect.objectContaining({ detail: { areas: [{ bounds: AREA, prompt: 'a red car' }] } }),
      expect.objectContaining({ detail: { prompt: 'a street' } }),
    ]);
  });

  it.each(['LLM_UNAVAILABLE', 'LLM_NO_VISION'])(
    'submits without area prompts when the assistant answers %s, and says why',
    async (code) => {
      const url = await fakeStudio(
        studioRoutes({
          '/rpc/frames/get': () => FRAME,
          '/rpc/projects/list': () => [PROJECT],
          '/rpc/models/list': () => [model],
          '/rpc/generate/submit': () => SUBMITTED,
          '/rpc/prompt/detail': () => appError(code, 503, 'no vision'),
        }),
      );

      const { exitCode, json } = await gen(
        ['run', '--refine', FRAME.id, '--mask', 'ast_0000000002'],
        { ONART_URL: url },
      );

      expect(exitCode).toBe(0);
      expect(inputsOf('/rpc/generate/submit')).toEqual([expect.objectContaining({ detail: {} })]);
      expect(json.warnings).toContainEqual(expect.stringContaining(code));
    },
  );

  it('sends the request the window’s «Деталізувати» sends, as a version of the frame', async () => {
    const url = await refineStudio();
    const { exitCode, json } = await gen(['run', '--refine', FRAME.id], { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ turnId: SUBMITTED.turnId, projectId: FRAME.projectId });
    expect(inputsOf('/rpc/generate/submit')).toEqual([
      expect.objectContaining({
        projectId: FRAME.projectId,
        threadId: FRAME.threadId,
        model: 'qwen-image-2.1',
        mode: 'img2img',
        profile: 'detail',
        init: FRAME.id,
        asVersion: true,
        seeds: [7],
        prompt: 'a coin',
        aspect: '1:1',
        author: 'agent:cli',
      }),
    ]);
  });
});

describe('onart models install', () => {
  it('queues the files of the variant named, and names the variants there are when it is none', async () => {
    const file = (role: string, variant: string) => ({
      role,
      variant: {
        id: variant,
        label: variant,
        origin: 'official',
        cpu: false,
        default: true,
        chosen: true,
      },
      name: `${role}.safetensors`,
      folder: 'diffusion_models',
      bytes: 10,
      status: { state: 'missing' },
    });
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/models/files': () => [
          {
            id: 'flux1-dev',
            kind: 'model',
            files: [file('unet', 'fp8'), file('vae', 'fp16')],
            complete: false,
          },
        ],
        '/rpc/models/download': () => ({
          queued: [{ target: 'flux1-dev', role: 'unet', name: 'unet' }],
        }),
      }),
    );
    const ok = await genShort(['models', 'install', 'flux1-dev', '--variant', 'fp8'], {
      ONART_URL: url,
    });
    const none = await gen(['models', 'install', 'flux1-dev', '--variant', 'q4'], {
      ONART_URL: url,
    });
    expect(ok.json).toEqual({ queued: ['unet'] });
    expect(inputsOf('/rpc/models/download')).toEqual([
      { files: [{ target: 'flux1-dev', role: 'unet', variant: 'fp8' }] },
    ]);
    expect(none.exitCode).toBe(1);
    expect(JSON.stringify(none.json)).toContain('fp8');
  });
});
