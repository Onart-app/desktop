import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  closeListener,
  fakeStudio,
  gen,
  genQuick,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { FRAME, job, PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

/** The routes `onart run` needs; `jobs` answers each `jobs.list` poll in turn. */
const studio = (jobs: (call: number) => unknown, extra: Record<string, () => unknown> = {}) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/jobs/list': (_input, call) => jobs(call),
      '/rpc/frames/get': () => FRAME,
      ...extra,
    }),
  );

const RUN = ['run', '--project', 'demo', '--prompt', 'a coin'];

describe('onart run (submit only)', () => {
  it('sends the request the options describe and prints the turn with its project and thread', async () => {
    const url = await studio(() => []);
    const { exitCode, json, stderr } = await gen(
      [
        ...RUN,
        '--negative',
        'blurry',
        '--profile',
        'sketch',
        '--aspect',
        '4:5',
        '--seed',
        '1,2',
        '--steps',
        '12',
        '--cfg',
        '2.5',
        '--transparent',
        '--force',
        '--author',
        'agent:fern',
        '--thread',
        'coins',
      ],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(json).toEqual({ ...SUBMITTED, projectId: PROJECT.id, threadId: THREAD.id });
    expect(stderr).toMatch(/1 job\(s\) queued; follow with: onart jobs --turn trn_0123456789/);
    expect(inputsOf('/rpc/threads/ensure')).toEqual([{ projectId: PROJECT.id, slug: 'coins' }]);
    expect(inputsOf('/rpc/generate/submit')).toEqual([
      {
        projectId: PROJECT.id,
        threadId: THREAD.id,
        author: 'agent:fern',
        model: 'qwen-image-2.1',
        mode: 't2i',
        prompt: 'a coin',
        negative: 'blurry',
        profile: 'sketch',
        aspect: '4:5',
        seeds: [1, 2],
        transparent: true,
        advanced: { steps: 12, cfg: 2.5 },
        force: true,
      },
    ]);
  });

  it('sends asVersion for --as-version and nothing without it', async () => {
    const url = await studio(() => []);
    const edit = [...RUN, '--mode', 'edit', '--ref', FRAME.id];

    const version = await gen([...edit, '--as-version'], { ONART_URL: url });
    const plain = await gen(edit, { ONART_URL: url });

    expect([version.exitCode, plain.exitCode]).toEqual([0, 0]);
    const [first, second] = inputsOf('/rpc/generate/submit') as Record<string, unknown>[];
    expect(first).toMatchObject({ mode: 'edit', refs: [FRAME.id], asVersion: true });
    expect(second).toMatchObject({ mode: 'edit', refs: [FRAME.id] });
    expect(second).not.toHaveProperty('asVersion');
  });

  it('sends --cfg 0 and refuses a negative --cfg before it calls the studio', async () => {
    const url = await studio(() => []);

    const negative = await gen([...RUN, '--cfg', '-1'], { ONART_URL: url });
    expect(negative.exitCode).toBe(1);
    expect(negative.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(inputsOf('/rpc/generate/submit')).toEqual([]);

    const zero = await gen([...RUN, '--cfg', '0'], { ONART_URL: url });
    expect(zero.exitCode).toBe(0);
    expect(inputsOf('/rpc/generate/submit')).toMatchObject([{ advanced: { cfg: 0 } }]);
  });

  it('sends --name as a slugified topic and refuses a name with no letters before any call', async () => {
    const url = await studio(() => []);

    const named = await gen([...RUN, '--name', 'Red_Scarf 2'], { ONART_URL: url });
    const bad = await gen([...RUN, '--name', '___'], { ONART_URL: url });

    expect(named.exitCode).toBe(0);
    expect((inputsOf('/rpc/generate/submit') as { topic?: string }[])[0]?.topic).toBe(
      'red-scarf-2',
    );
    expect(bad.exitCode).toBe(1);
    expect(inputsOf('/rpc/generate/submit')).toHaveLength(1);
  });

  it('sends each --lora as a name with its strength, left out when none is given', async () => {
    const url = await studio(() => []);

    const { exitCode } = await gen(
      [...RUN, '--lora', 'style/ink:0.8', '--lora', 'photo.safetensors'],
      { ONART_URL: url },
    );
    await gen(RUN, { ONART_URL: url });

    expect(exitCode).toBe(0);
    const [withLoras, without] = inputsOf('/rpc/generate/submit') as { loras?: unknown }[];
    expect(withLoras?.loras).toEqual([
      { name: 'style/ink', strength: 0.8 },
      { name: 'photo.safetensors' },
    ]);
    expect(without).not.toHaveProperty('loras');
  });

  it('refuses a malformed --lora before any studio call', async () => {
    const url = await studio(() => []);

    const { exitCode, json } = await gen([...RUN, '--lora', 'ink:strong'], { ONART_URL: url });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(inputsOf('/rpc/projects/list')).toEqual([]);
    expect(inputsOf('/rpc/generate/submit')).toEqual([]);
  });

  it('passes the studio refusal of a LoRA on: no such file is exit 1', async () => {
    const url = await studio(() => [], {
      '/rpc/generate/submit': () => appError('NOT_FOUND', 404, 'No LoRA nope in the LoRA folders'),
    });

    const { exitCode, json } = await gen([...RUN, '--lora', 'nope'], { ONART_URL: url });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('defaults: thread main, agent:cli, the project model, mode by images', async () => {
    const url = await studio(() => []);
    const { exitCode } = await gen([...RUN, '--ref', 'frm_aaaaaaaaaa', '--strength', '0.5'], {
      ONART_URL: url,
    });
    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/threads/ensure')).toEqual([{ projectId: PROJECT.id, slug: 'main' }]);
    expect(inputsOf('/rpc/generate/submit')).toEqual([
      expect.objectContaining({
        author: 'agent:cli',
        mode: 'edit',
        refs: ['frm_aaaaaaaaaa'],
        strength: 0.5,
      }) as unknown,
    ]);
  });

  it('imports image files as assets (Windows and WSL spelling) and uses the asset ids', async () => {
    const asset = {
      id: 'ast_0123456789',
      projectId: PROJECT.id,
      sha256: 'b'.repeat(64),
      name: 'ref.png',
      format: 'png',
      width: 8,
      height: 8,
      path: { win: 'E:\\out\\_refs\\x.png', wsl: '/mnt/e/out/_refs/x.png' },
      createdAt: '2026-10-16T10:00:00.000Z',
    };
    const url = await studio(() => [], { '/rpc/assets/import': () => asset });

    const { exitCode } = await gen(
      [
        ...RUN,
        '--mode',
        'img2img',
        '--init',
        '/mnt/e/pics/in.png',
        '--ref',
        'E:\\pics\\style.png',
        '--mask',
        'frm_aaaaaaaaaa',
      ],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/assets/import')).toEqual([
      { projectId: PROJECT.id, path: 'E:\\pics\\style.png' },
      { projectId: PROJECT.id, path: 'E:\\pics\\in.png' },
    ]);
    expect(inputsOf('/rpc/generate/submit')).toEqual([
      expect.objectContaining({
        mode: 'img2img',
        init: 'ast_0123456789',
        refs: ['ast_0123456789'],
        mask: 'frm_aaaaaaaaaa',
      }) as unknown,
    ]);
  });

  it('reads the prompt and negative from files (UTF-8) and refuses a prompt given twice', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cli-run-'));
    try {
      writeFileSync(join(dir, 'p.txt'), 'fur coat\n', 'utf8');
      writeFileSync(join(dir, 'n.txt'), 'blurred\n', 'utf8');
      const url = await studio(() => []);
      const { exitCode } = await gen(
        [
          'run',
          '--project',
          'demo',
          '--prompt-file',
          join(dir, 'p.txt'),
          '--negative-file',
          join(dir, 'n.txt'),
        ],
        { ONART_URL: url },
      );
      expect(exitCode).toBe(0);
      expect(inputsOf('/rpc/generate/submit')).toEqual([
        expect.objectContaining({ prompt: 'fur coat', negative: 'blurred' }) as unknown,
      ]);

      const both = await gen([...RUN, '--prompt-file', join(dir, 'p.txt')], { ONART_URL: url });
      expect(both.exitCode).toBe(1);
      expect(both.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it('refuses bad input before it calls the studio', async () => {
    const url = await studio(() => []);
    for (const argv of [
      ['run'],
      [...RUN, '--strength', '2'],
      [...RUN, '--seed', 'x'],
      [...RUN, '--aspect', 'wide'],
      [...RUN, '--width', '10'],
      [...RUN, '--author', 'nobody'],
      [...RUN, '--thread', 'Bad Slug'],
      [...RUN, '--ref', '   '],
      [...RUN, '--count', '0'],
    ]) {
      const { exitCode, json } = await gen(argv, { ONART_URL: url });
      expect(exitCode, argv.join(' ')).toBe(1);
      expect(json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    }
    expect(inputsOf('/rpc/generate/submit')).toEqual([]);
  });

  it('says what is missing: an unknown project, a project with no default model', async () => {
    const url = await studio(() => []);
    const unknown = await gen(['run', '--project', 'nope', '--prompt', 'x'], { ONART_URL: url });
    expect(unknown.exitCode).toBe(1);
    expect(unknown.json).toMatchObject({
      error: { code: 'NOT_FOUND', message: expect.stringContaining('known: demo') as unknown },
    });

    const bare = { ...PROJECT, defaultModel: undefined };
    const bareUrl = await studio(() => [], {
      '/rpc/projects/list': () => [bare],
      '/rpc/models/list': () => [],
    });
    const noModel = await gen(RUN, { ONART_URL: bareUrl });
    expect(noModel.exitCode).toBe(1);
    expect(noModel.json).toMatchObject({ error: { code: 'INVALID_INPUT', message: /No model/ } });
  });

  it('keeps the studio refusal: a model that cannot do the mode is exit 1', async () => {
    const url = await studio(() => [], {
      '/rpc/generate/submit': () => appError('UNSUPPORTED_BY_MODEL', 422, 'No mode "edit"'),
    });
    const { exitCode, json } = await gen([...RUN, '--mode', 'edit'], { ONART_URL: url });
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'UNSUPPORTED_BY_MODEL' } });
  });

  it('refuses a model not in memory with exit 7 and its hint, queuing nothing; --if-not-loaded wait queues it and --wait warns once and keeps waiting', async () => {
    const missing = {
      model: 'qwen-image-2.1',
      missing: [{ key: 'diffusion:0123456789abcdef', role: 'diffusion', name: 'Qwen Image 2.1' }],
      hint: 'onart load qwen-image-2.1',
    };
    const refusing = await studio(() => [], {
      '/rpc/generate/submit': () => ({
        status: 409,
        json: {
          defined: true,
          code: 'MODEL_NOT_LOADED',
          status: 409,
          message: 'qwen-image-2.1 is not in memory',
          data: missing,
        },
      }),
    });
    const refused = await gen([...RUN, '--wait'], { ONART_URL: refusing });
    expect(refused.exitCode).toBe(7);
    expect(refused.json).toMatchObject({
      error: { code: 'MODEL_NOT_LOADED', details: { hint: 'onart load qwen-image-2.1' } },
    });
    expect(inputsOf('/rpc/jobs/list')).toEqual([]);

    const waiting = await studio((call) => [job({ state: call < 3 ? 'waiting_model' : 'done' })], {
      '/rpc/generate/submit': () => ({
        ...SUBMITTED,
        waitingFor: { keys: ['diffusion:0123456789abcdef'], offer: 'none' },
      }),
    });
    const { exitCode, stderr } = await gen([...RUN, '--if-not-loaded', 'wait', '--wait'], {
      ONART_URL: waiting,
    });
    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/generate/submit').at(-1)).toMatchObject({ ifNotLoaded: 'wait' });
    expect(stderr.match(/not in memory/g)).toHaveLength(1);
    expect(inputsOf('/rpc/jobs/list').length).toBeGreaterThanOrEqual(3);
  });
});

describe('onart run --wait', () => {
  it('follows the job until it ends and prints the frame with both path forms', async () => {
    const url = await studio((call) => [job({ state: call < 3 ? 'running' : 'done' })]);
    const { exitCode, json, stderr } = await gen([...RUN, '--wait'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({
      turnId: SUBMITTED.turnId,
      projectId: PROJECT.id,
      warnings: ['a warning'],
      jobs: [{ id: 'job_0123456789', state: 'done' }],
      frames: [
        {
          id: 'frm_0123456789',
          files: {
            image: {
              win: expect.any(String) as unknown,
              wsl: '/mnt/e/out/main/coin_qwen21_s7.png',
            },
          },
        },
      ],
    });
    expect(stderr).toMatch(/job_0123456789 \(seed 7\) running/);
    expect(inputsOf('/rpc/jobs/list').length).toBeGreaterThanOrEqual(3);
  });

  it('exits 2 with the failed job’s own code and message, keeping the report', async () => {
    const failed = job({
      state: 'failed',
      frameId: undefined,
      error: { code: 'ENGINE_FAILED', message: 'out of memory', details: { kind: 'oom' } },
    });
    const url = await studio(() => [failed]);
    const { exitCode, json } = await gen([...RUN, '--wait'], { ONART_URL: url });
    expect(exitCode).toBe(2);
    expect(json).toMatchObject({
      error: {
        code: 'ENGINE_FAILED',
        message: 'job_0123456789 failed: out of memory',
        details: { turnId: SUBMITTED.turnId, jobs: [{ state: 'failed' }], frames: [] },
      },
    });
  });

  it('exits 5 when a job was cancelled', async () => {
    const url = await studio(() => [job({ state: 'cancelled', frameId: undefined })]);
    const { exitCode, json } = await gen([...RUN, '--wait'], { ONART_URL: url });
    expect(exitCode).toBe(5);
    expect(json).toMatchObject({ error: { code: 'CANCELLED' } });
  });

  it('exits 3 when the wait runs out, leaving the jobs running', async () => {
    const url = await studio(() => [job({ state: 'running', frameId: undefined })]);
    const started = performance.now();
    const { exitCode, json } = await genQuick([...RUN, '--wait', '--wait-timeout', '1'], {
      ONART_URL: url,
    });
    expect(exitCode).toBe(3);
    expect(json).toMatchObject({
      error: {
        code: 'WAIT_TIMED_OUT',
        details: { turnId: SUBMITTED.turnId, jobs: [{ id: 'job_0123456789', state: 'running' }] },
      },
    });
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('exits 4 when the studio goes away mid-wait', async () => {
    const url = await studio((call) => {
      if (call === 1) {
        setTimeout(() => void closeListener(), 3);
      }
      return [job({ state: 'running', frameId: undefined })];
    });
    const { exitCode, json } = await gen([...RUN, '--wait'], { ONART_URL: url });
    expect(exitCode).toBe(4);
    expect(json).toMatchObject({ error: { code: 'STUDIO_UNREACHABLE' } });
  });
});

describe('onart pp --wait', () => {
  it('follows the post-processing job like a run and prints the child frame', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/postprocess/run': () => SUBMITTED,
        '/rpc/jobs/list': () => [job({ mode: 'upscale-2048' })],
        '/rpc/frames/get': () => FRAME,
      }),
    );
    const { exitCode, json } = await gen(['pp', '2048', 'frm_aaaaaaaaaa', '--wait'], {
      ONART_URL: url,
    });
    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ frames: [{ id: 'frm_0123456789' }] });
  });
});
