import { afterEach, describe, expect, it } from 'vitest';

import { CLIENT_HEADER, SANDBOX_SLUG } from '@onart/contracts';
import { z } from 'zod';

import {
  appError,
  fakeStudio,
  inputsOf,
  QUICK_SECOND,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { FRAME, PROJECT, SUBMITTED, THREAD, job } from '../testing/fixtures.ts';
import { createProgress } from './progress.ts';
import { toToolResult } from './result.ts';
import { testTool } from './testing/tool-context.ts';
import { generateTool, runGenerate as generate } from './tools/generate.ts';

import type { ProgressUpdate } from './progress.ts';

afterEach(stopFakeStudio);

/** `generate` in the fake studio's one project, `demo`, unless the call names another. */
const runGenerate = (
  input: Omit<Parameters<typeof generate>[0], 'project'> & { project?: string },
  tool: Parameters<typeof generate>[1],
): ReturnType<typeof generate> => generate({ project: 'demo', ...input }, tool);

const ASSET = {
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

/** The routes `generate` needs; `jobs` answers each poll in turn. */
const studio = (
  jobs: (call: number) => unknown = () => [job()],
  extra: Record<string, () => unknown> = {},
) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/jobs/list': (_input, call) => jobs(call),
      '/rpc/frames/get': () => FRAME,
      '/rpc/assets/import': () => ASSET,
      ...extra,
    }),
  );

describe('generate', () => {
  it('works in the sandbox with no project, and its project field says so', async () => {
    const sandbox = { ...PROJECT, id: 'prj_9876543210', slug: SANDBOX_SLUG };
    const { tool } = testTool(await studio(undefined, { '/rpc/projects/list': () => [sandbox] }));

    await generate({ prompt: 'a coin', wait: false }, tool);

    expect(inputsOf('/rpc/generate/submit')).toMatchObject([{ projectId: sandbox.id }]);
    const fields = JSON.stringify(z.toJSONSchema(generateTool.input));
    expect(fields).toContain(`default \\"${SANDBOX_SLUG}\\"`);
    expect(fields).not.toContain('no default');
  });

  it('sends asVersion when asked and nothing otherwise', async () => {
    const { tool } = testTool(await studio());

    await runGenerate({ prompt: 'a coin', wait: false, refs: [FRAME.id], asVersion: true }, tool);
    await runGenerate({ prompt: 'a coin', wait: false, refs: [FRAME.id], asVersion: false }, tool);

    const [asked, off] = inputsOf('/rpc/generate/submit') as Record<string, unknown>[];
    expect(asked).toMatchObject({ refs: [FRAME.id], asVersion: true });
    expect(off).not.toHaveProperty('asVersion');
  });

  it('expand makes one turn per combination and shapes each', async () => {
    const { tool } = testTool(await studio());

    const outcome = await runGenerate(
      { prompt: 'a {red|blue} coin', wait: false, expand: true },
      tool,
    );

    expect(inputsOf('/rpc/generate/submit')).toMatchObject([
      { prompt: 'a red coin' },
      { prompt: 'a blue coin' },
    ]);
    expect('error' in outcome).toBe(false);
    expect((outcome as { result: unknown }).result).toMatchObject({
      turns: [{ status: 'queued', prompt: 'a red coin' }, { status: 'queued' }],
    });

    const waited = await runGenerate({ prompt: 'a {red|blue} coin', expand: true }, tool);
    expect((waited as { result: unknown }).result).toMatchObject({
      turns: [
        { status: 'done', prompt: 'a red coin' },
        { status: 'done', prompt: 'a blue coin' },
      ],
    });
  });

  it('sends the area as size beside a ratio, or an exact width and height', async () => {
    const { tool } = testTool(await studio());
    await runGenerate({ prompt: 'a coin', aspect: '16:9', size: 1024, wait: false }, tool);
    await runGenerate({ prompt: 'a coin', width: 512, height: 768, wait: false }, tool);

    expect(inputsOf('/rpc/generate/submit')).toMatchObject([
      { aspect: '16:9', size: 1024 },
      { aspect: { width: 512, height: 768 } },
    ]);
  });

  it('sends a cfg of 0 and refuses a negative one before any call', async () => {
    const { tool } = testTool(await studio());
    expect(await runGenerate({ prompt: 'a coin', cfg: -1, wait: false }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'INVALID_INPUT' },
    });
    expect(inputsOf('/rpc/generate/submit')).toEqual([]);
    await runGenerate({ prompt: 'a coin', cfg: 0, wait: false }, tool);
    expect(inputsOf('/rpc/generate/submit')).toMatchObject([{ advanced: { cfg: 0 } }]);
  });

  it("sends the model's own knobs as advanced.params", async () => {
    const { tool } = testTool(await studio());
    await runGenerate(
      { prompt: 'a coin', params: { shift: 5, style: 'nested', swap: true }, wait: false },
      tool,
    );
    expect(inputsOf('/rpc/generate/submit')).toMatchObject([
      { advanced: { params: { shift: 5, style: 'nested', swap: true } } },
    ]);
  });

  it('submits the request onart run would, waits, and returns concise frames', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runGenerate(
      {
        prompt: 'a coin',
        project: 'demo',
        thread: 'coins',
        negative: 'blurry',
        profile: 'sketch',
        aspect: '4:5',
        seeds: [1, 2],
        steps: 12,
        cfg: 2.5,
        transparent: true,
        force: true,
        loras: [{ name: 'ink', strength: 0.8 }, { name: 'paper' }],
        name: 'Gold Coin',
      },
      tool,
    );

    expect(inputsOf('/rpc/generate/submit')).toEqual([
      {
        projectId: PROJECT.id,
        threadId: THREAD.id,
        author: 'agent:tester',
        model: 'qwen-image-2.1',
        mode: 't2i',
        prompt: 'a coin',
        topic: 'gold-coin',
        negative: 'blurry',
        loras: [{ name: 'ink', strength: 0.8 }, { name: 'paper' }],
        profile: 'sketch',
        aspect: '4:5',
        seeds: [1, 2],
        transparent: true,
        advanced: { steps: 12, cfg: 2.5 },
        force: true,
      },
    ]);
    expect(seen.every((request) => request.headers[CLIENT_HEADER] === 'mcp')).toBe(true);
    expect(outcome).toMatchObject({
      exitCode: 0,
      result: {
        status: 'done',
        turnId: 'trn_0123456789',
        warnings: ['a warning'],
        projectId: PROJECT.id,
      },
    });
    const frames =
      'result' in outcome ? (outcome.result as { frames: Record<string, unknown>[] }).frames : [];
    expect(frames[0]).toMatchObject({
      id: 'frm_0123456789',
      path: { win: 'E:\\out\\main\\coin_qwen21_s7.png', wsl: '/mnt/e/out/main/coin_qwen21_s7.png' },
      seed: 7,
    });
    expect(frames[0]).not.toHaveProperty('prompt');
  });

  it('with wait: false returns the queued turn at once', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runGenerate({ prompt: 'a coin', wait: false }, tool);
    expect(outcome).toMatchObject({
      result: {
        status: 'queued',
        projectId: PROJECT.id,
        threadId: THREAD.id,
        turnId: 'trn_0123456789',
        jobIds: ['job_0123456789'],
      },
    });
    expect(inputsOf('/rpc/jobs/list')).toHaveLength(0);
  });

  it('signs with the call author, else the server default, and refuses the user', async () => {
    const { tool } = testTool(await studio());
    await runGenerate({ prompt: 'a', wait: false, author: 'agent:fern' }, tool);
    await runGenerate({ prompt: 'a', wait: false }, tool);
    expect(
      inputsOf('/rpc/generate/submit').map((input) => (input as { author: string }).author),
    ).toEqual(['agent:fern', 'agent:tester']);
    const before = seen.length;
    expect(await runGenerate({ prompt: 'a', author: 'user' }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'INVALID_INPUT' },
    });
    expect(seen).toHaveLength(before);
  });

  it('sends the named pictures as images, a file imported and an id as it is', async () => {
    const { tool } = testTool(await studio());
    await runGenerate(
      {
        prompt: 'a',
        wait: false,
        mode: 'guided',
        images: { control: ['/mnt/e/in/pose.png'], style: ['frm_0123456789'] },
      },
      tool,
    );
    expect(inputsOf('/rpc/generate/submit')).toMatchObject([
      { mode: 'guided', images: { control: ['ast_0123456789'], style: ['frm_0123456789'] } },
    ]);
  });

  it('refuses a relative path before any call', async () => {
    const { tool } = testTool(await studio());
    for (const input of [
      { prompt: 'a', refs: ['frm_0123456789', 'ref.png'] },
      { prompt: 'a', init: 'init.png' },
      { prompt: 'a', mask: '..\\mask.png' },
      { prompt: 'a', images: { control: ['pose.png'] } },
    ]) {
      expect(await runGenerate(input, tool)).toMatchObject({
        exitCode: 1,
        error: {
          code: 'INVALID_INPUT',
          message: expect.stringContaining('absolute path') as unknown,
        },
      });
    }
    expect(seen).toHaveLength(0);
  });

  it('imports an absolute path as an asset and passes ids as they are', async () => {
    const { tool } = testTool(await studio());
    await runGenerate(
      { prompt: 'a', wait: false, refs: ['frm_0123456789', '/mnt/e/in/ref.png'] },
      tool,
    );
    expect(inputsOf('/rpc/assets/import')).toEqual([
      { projectId: PROJECT.id, path: 'E:\\in\\ref.png' },
    ]);
    expect(inputsOf('/rpc/generate/submit')).toMatchObject([
      { refs: ['frm_0123456789', 'ast_0123456789'], mode: 'edit' },
    ]);
  });

  it('refuses seeds together with count, and turns a typed refusal into its exit class', async () => {
    const { tool } = testTool(await studio());
    expect(await runGenerate({ prompt: 'a', seeds: [1], count: 2 }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'INVALID_INPUT' },
    });
    const refusing = await studio(undefined, {
      '/rpc/generate/submit': () => appError('UNSUPPORTED_BY_MODEL', 422, 'no such mode'),
    });
    expect(await runGenerate({ prompt: 'a' }, testTool(refusing).tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'UNSUPPORTED_BY_MODEL' },
    });
  });

  it('reports a failed job as a failure that keeps the frames, concise', async () => {
    const url = await studio(() => [
      job({
        state: 'failed',
        error: { code: 'ENGINE_FAILED', message: 'oom', details: { kind: 'oom' } },
      }),
      job({ id: 'job_1111111111' }),
    ]);
    const outcome = await runGenerate({ prompt: 'a' }, testTool(url).tool);
    expect(outcome).toMatchObject({ exitCode: 2, error: { code: 'ENGINE_FAILED' } });
    const result = toToolResult(outcome, 'generate');
    expect(result.isError).toBe(true);
    const frames = (
      result.structuredContent as { error: { details: { frames: Record<string, unknown>[] } } }
    ).error.details.frames;
    expect(frames[0]).toHaveProperty('path');
    expect(frames[0]).not.toHaveProperty('prompt');
  });

  it('is a success with status running when the wait runs out', async () => {
    const url = await studio(() => [job({ state: 'running' })]);
    const outcome = await runGenerate(
      { prompt: 'a', wait_timeout_s: 1 },
      testTool(url, QUICK_SECOND).tool,
    );
    expect(outcome).toMatchObject({ exitCode: 3 });
    expect(toToolResult(outcome, 'generate')).toMatchObject({
      structuredContent: {
        status: 'running',
        turnId: 'trn_0123456789',
        jobs: [{ id: 'job_0123456789', state: 'running' }],
        projectId: PROJECT.id,
        threadId: THREAD.id,
      },
    });
  });

  it('keeps the turn id when the studio goes away mid-wait', async () => {
    let calls = 0;
    const url = await studio(() => {
      calls += 1;
      return calls === 1 ? [job({ state: 'running' })] : appError('INTERNAL', 500, 'boom');
    });
    const outcome = await runGenerate({ prompt: 'a' }, testTool(url).tool);
    expect(outcome).toMatchObject({
      exitCode: 2,
      error: { details: { turnId: 'trn_0123456789' } },
    });
  });

  it('reports each poll to progress with the turn id first', async () => {
    const sent: ProgressUpdate[] = [];
    const progress = createProgress({ send: (update) => void sent.push(update) });
    let call = 0;
    const url = await studio(() => {
      call += 1;
      return call < 3
        ? [job({ state: 'running', progress: { phase: 'running', step: call, steps: 30 } })]
        : [job()];
    });
    await runGenerate({ prompt: 'a' }, testTool(url, { progress }).tool);
    progress.stop();
    expect(sent.length).toBeGreaterThanOrEqual(3);
    expect(sent[0]?.message).toMatch(/^trn_0123456789 0\/1 done; job_0123456789 running 1\/30$/);
    expect(sent.at(-1)?.message).toBe('trn_0123456789 1/1 done');
  });

  it('ends at once when cancelled mid-wait and sends no jobs.cancel', async () => {
    const url = await studio(() => [job({ state: 'running' })]);
    const { tool, cancel } = testTool(url);
    const running = runGenerate({ prompt: 'a', wait_timeout_s: 60 }, tool);
    await new Promise((resolve) => setTimeout(resolve, 80));
    cancel(new Error('cancelled'));
    await expect(running).rejects.toThrow();
    expect(inputsOf('/rpc/jobs/cancel')).toHaveLength(0);
    expect(seen.some((request) => request.url === '/rpc/jobs/cancel')).toBe(false);
  });
});
