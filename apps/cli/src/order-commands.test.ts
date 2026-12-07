import { afterEach, describe, expect, it } from 'vitest';

import {
  fakeStudio,
  gen,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { FRAME, PROJECT } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const OTHER = {
  ...PROJECT,
  id: 'prj_9876543210',
  slug: 'other',
  pinnedAt: '2026-10-29T10:00:00.000Z',
};

describe('onart frames order', () => {
  it('places frames first, last, before or after, and refuses no place, two places or a bad id before any call', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/frames/order': () => ({ items: [FRAME] }) }));

    const done = await gen(['frames', 'order', FRAME.id, '--first'], { ONART_URL: url });
    expect(done.exitCode).toBe(0);
    expect(done.json).toMatchObject({ items: [{ id: FRAME.id }] });
    await gen(['frames', 'order', FRAME.id, '--last'], { ONART_URL: url });
    await gen(['frames', 'order', FRAME.id, '--before', 'frm_9876543210'], { ONART_URL: url });
    await gen(['frames', 'order', FRAME.id, '--after', 'frm_9876543210'], { ONART_URL: url });
    expect(inputsOf('/rpc/frames/order')).toEqual([
      { frameIds: [FRAME.id], to: 'first' },
      { frameIds: [FRAME.id], to: 'last' },
      { frameIds: [FRAME.id], before: 'frm_9876543210' },
      { frameIds: [FRAME.id], after: 'frm_9876543210' },
    ]);

    seen.length = 0;
    for (const args of [
      ['frames', 'order', FRAME.id],
      ['frames', 'order', FRAME.id, '--first', '--last'],
      ['frames', 'order', 'trn_0123456789', '--first'],
    ]) {
      const refused = await gen(args, { ONART_URL: url });
      expect(refused.exitCode, args.join(' ')).toBe(1);
      expect(refused.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    }
    expect(seen).toHaveLength(0);
  });
});

describe('onart project order', () => {
  it('places a project by slug, keeps its section unless told, and pins or unpins with --pin / --unpin', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT, OTHER],
        '/rpc/projects/order': () => PROJECT,
      }),
    );

    expect((await gen(['project', 'order', 'demo', '--first'], { ONART_URL: url })).exitCode).toBe(
      0,
    );
    await gen(['project', 'order', 'demo', '--before', 'other', '--pin'], { ONART_URL: url });
    await gen(['project', 'order', 'other', '--last'], { ONART_URL: url });
    await gen(['project', 'order', 'other', '--after', 'demo', '--unpin'], { ONART_URL: url });
    expect(inputsOf('/rpc/projects/order')).toEqual([
      { id: PROJECT.id, pinned: false, to: 'first' },
      { id: PROJECT.id, pinned: true, before: OTHER.id },
      { id: OTHER.id, pinned: true, to: 'last' },
      { id: OTHER.id, pinned: false, after: PROJECT.id },
    ]);

    const placed = inputsOf('/rpc/projects/order').length;
    const both = await gen(['project', 'order', 'demo', '--first', '--pin', '--unpin'], {
      ONART_URL: url,
    });
    expect(both.exitCode).toBe(1);
    const unknown = await gen(['project', 'order', 'nope', '--first'], { ONART_URL: url });
    expect(unknown.exitCode).toBe(1);
    expect(inputsOf('/rpc/projects/order')).toHaveLength(placed);
  });
});

describe('onart project time-order', () => {
  it('asks frames.arrange for the project’s time order and answers its frames as they stood', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/frames/arrange': () => ({ was: [FRAME.id] }),
      }),
    );
    const done = await gen(['project', 'time-order', 'demo'], { ONART_URL: url });
    expect(done.exitCode).toBe(0);
    expect(done.json).toEqual({ was: [FRAME.id] });
    expect(inputsOf('/rpc/frames/arrange')).toEqual([{ projectId: PROJECT.id, by: 'time' }]);

    const unknown = await gen(['project', 'time-order', 'nope'], { ONART_URL: url });
    expect(unknown.exitCode).toBe(1);
    expect(inputsOf('/rpc/frames/arrange')).toHaveLength(1);
  });
});
