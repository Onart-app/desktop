import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  inputsOf,
  QUICK_SECOND,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { FRAME, SUBMITTED, job } from '../testing/fixtures.ts';
import { toToolResult } from './result.ts';
import { testTool } from './testing/tool-context.ts';
import { runPostprocess } from './tools/postprocess.ts';

afterEach(stopFakeStudio);

const CHILD = { ...FRAME, id: 'frm_0000000001' as const, parentId: FRAME.id };

const studio = (
  jobs: (call: number) => unknown = () => [job({ frameId: CHILD.id })],
  extra: Record<string, () => unknown> = {},
) =>
  fakeStudio(
    studioRoutes({
      '/rpc/postprocess/run': () => SUBMITTED,
      '/rpc/jobs/list': (_input, call) => jobs(call),
      '/rpc/frames/get': () => CHILD,
      ...extra,
    }),
  );

describe('postprocess', () => {
  it('runs upscale-2048 and returns the concise child frame', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runPostprocess({ frame: FRAME.id, kind: 'upscale-2048' }, tool);
    expect(outcome).toMatchObject({
      result: { status: 'done', frames: [{ id: CHILD.id, parentId: FRAME.id }] },
    });
    expect(inputsOf('/rpc/postprocess/run')).toEqual([
      { frameId: FRAME.id, kind: 'upscale-2048', author: 'agent:tester' },
    ]);
  });

  it('maps cutout and force, and signs with the given author', async () => {
    const { tool } = testTool(await studio());
    await runPostprocess(
      { frame: FRAME.id, kind: 'cutout', force: true, author: 'agent:fern', wait: false },
      tool,
    );
    expect(inputsOf('/rpc/postprocess/run')).toEqual([
      { frameId: FRAME.id, kind: 'cutout', author: 'agent:fern', force: true },
    ]);
  });

  it('sends the size, the helper row and the degrid of an upscale', async () => {
    const { tool } = testTool(await studio());
    await runPostprocess(
      {
        frame: FRAME.id,
        kind: 'upscale',
        long_side: 4096,
        helper: 'upscaler:RealESRGAN_x4plus.pth',
        degrid: 'on',
        wait: false,
      },
      tool,
    );
    expect(inputsOf('/rpc/postprocess/run')).toEqual([
      {
        frameId: FRAME.id,
        kind: 'upscale',
        author: 'agent:tester',
        upscale: { longSide: 4096 },
        helper: 'upscaler:RealESRGAN_x4plus.pth',
        degrid: 'on',
      },
    ]);
  });

  it('takes whiten from the enum: the kind reaches the studio as `whiten`', async () => {
    const { tool } = testTool(await studio());
    await runPostprocess({ frame: FRAME.id, kind: 'whiten', wait: false }, tool);
    expect(inputsOf('/rpc/postprocess/run')).toEqual([
      { frameId: FRAME.id, kind: 'whiten', author: 'agent:tester' },
    ]);
  });

  it('with wait: false returns the queued turn at once', async () => {
    const { tool } = testTool(await studio());
    expect(
      await runPostprocess({ frame: FRAME.id, kind: 'cutout', wait: false }, tool),
    ).toMatchObject({ result: { status: 'queued', jobIds: ['job_0123456789'] } });
    expect(inputsOf('/rpc/jobs/list')).toHaveLength(0);
  });

  it('refuses the user as author before any call', async () => {
    const { tool } = testTool(await studio());
    expect(
      await runPostprocess({ frame: FRAME.id, kind: 'cutout', author: 'user' }, tool),
    ).toMatchObject({ exitCode: 1, error: { code: 'INVALID_INPUT' } });
    expect(seen).toHaveLength(0);
  });

  it('is a success with status running when the wait runs out', async () => {
    const { tool } = testTool(await studio(() => [job({ state: 'running' })]), QUICK_SECOND);
    const outcome = await runPostprocess(
      { frame: FRAME.id, kind: 'upscale-2048', wait_timeout_s: 1 },
      tool,
    );
    expect(toToolResult(outcome, 'postprocess')).toMatchObject({
      structuredContent: { status: 'running', turnId: SUBMITTED.turnId },
    });
  });

  it('turns a typed refusal into its exit class', async () => {
    const { tool } = testTool(
      await studio(undefined, {
        '/rpc/postprocess/run': () => appError('NOT_FOUND', 404, 'no frame'),
      }),
    );
    expect(await runPostprocess({ frame: FRAME.id, kind: 'cutout' }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'NOT_FOUND' },
    });
  });
});
