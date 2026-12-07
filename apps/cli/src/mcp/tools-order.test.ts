import { afterEach, describe, expect, it } from 'vitest';

import {
  fakeStudio,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { FRAME, PROJECT } from '../testing/fixtures.ts';
import { testTool } from './testing/tool-context.ts';
import { runFrames } from './tools/frames.ts';
import { runProjects } from './tools/projects.ts';

afterEach(stopFakeStudio);

describe('the order action of frames and projects', () => {
  it('places frames and a project like the onart commands, and refuses a missing or double place before any call', async () => {
    const { tool } = testTool(
      await fakeStudio(
        studioRoutes({
          '/rpc/frames/order': () => ({ items: [FRAME] }),
          '/rpc/projects/list': () => [
            PROJECT,
            { ...PROJECT, id: 'prj_9876543210', slug: 'other' },
          ],
          '/rpc/projects/order': () => PROJECT,
        }),
      ),
    );

    expect(await runFrames({ action: 'order', ids: [FRAME.id], to: 'last' }, tool)).toMatchObject({
      result: { items: [{ id: FRAME.id }] },
    });
    await runFrames({ action: 'order', ids: [FRAME.id], after: 'frm_9876543210' }, tool);
    expect(inputsOf('/rpc/frames/order')).toEqual([
      { frameIds: [FRAME.id], to: 'last' },
      { frameIds: [FRAME.id], after: 'frm_9876543210' },
    ]);

    await runProjects({ action: 'order', slug: 'demo', before: 'other', pin: true }, tool);
    expect(inputsOf('/rpc/projects/order')).toEqual([
      { id: PROJECT.id, pinned: true, before: 'prj_9876543210' },
    ]);

    seen.length = 0;
    for (const outcome of [
      await runFrames({ action: 'order', ids: [FRAME.id] }, tool),
      await runFrames({ action: 'order', ids: [FRAME.id], to: 'first', before: 'frm_1' }, tool),
      await runFrames({ action: 'order', to: 'first' }, tool),
      await runFrames({ action: 'order', ids: [FRAME.id], to: 'first', vote: 'like' }, tool),
      await runProjects({ action: 'order', slug: 'demo' }, tool),
      await runProjects({ action: 'order', to: 'first' }, tool),
    ]) {
      expect(outcome).toMatchObject({ exitCode: 1, error: { code: 'INVALID_INPUT' } });
    }
    expect(seen).toHaveLength(0);
  });
});

describe('the time_order action of projects', () => {
  it('gives the project the time order back like onart project time-order, and takes no stray field', async () => {
    const { tool } = testTool(
      await fakeStudio(
        studioRoutes({
          '/rpc/projects/list': () => [PROJECT],
          '/rpc/frames/arrange': () => ({ was: [] }),
        }),
      ),
    );
    expect(await runProjects({ action: 'time_order', slug: 'demo' }, tool)).toMatchObject({
      result: { was: [] },
    });
    expect(inputsOf('/rpc/frames/arrange')).toEqual([{ projectId: PROJECT.id, by: 'time' }]);

    seen.length = 0;
    for (const outcome of [
      await runProjects({ action: 'time_order' }, tool),
      await runProjects({ action: 'time_order', slug: 'demo', pin: true }, tool),
    ]) {
      expect(outcome).toMatchObject({ exitCode: 1, error: { code: 'INVALID_INPUT' } });
    }
    expect(seen).toHaveLength(0);
  });
});
