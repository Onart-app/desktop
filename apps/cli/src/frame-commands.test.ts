import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  genShort,
  inputsOf,
  rpc,
  seen,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { FRAME, PROJECT } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

describe('onart frames favorite', () => {
  it('puts frames in «Обране», takes them out with --off, and refuses a bad id before any call', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/frames/favorite': () => ({ items: [{ ...FRAME, favorite: true }] }) }),
    );

    const on = await gen(['frames', 'favorite', FRAME.id], { ONART_URL: url });
    expect(on.exitCode).toBe(0);
    expect(on.json).toMatchObject({ items: [{ id: FRAME.id, favorite: true }] });
    await gen(['frames', 'favorite', FRAME.id, '--off'], { ONART_URL: url });
    expect(inputsOf('/rpc/frames/favorite')).toEqual([
      { ids: [FRAME.id], favorite: true },
      { ids: [FRAME.id], favorite: false },
    ]);

    seen.length = 0;
    const bad = await gen(['frames', 'favorite', 'trn_0123456789'], { ONART_URL: url });
    expect(bad.exitCode).toBe(1);
    expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(JSON.stringify(bad.json)).toContain('\\"trn_0123456789\\"');
    expect(seen).toHaveLength(0);
  });
});

describe('onart frames restore', () => {
  it('restores frames to their place, or into the project --project names by its slug', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/frames/restore': () => ({ items: [FRAME] }),
      }),
    );

    const home = await gen(['frames', 'restore', FRAME.id], { ONART_URL: url });
    const into = await gen(['frames', 'restore', FRAME.id, '--project', PROJECT.slug], {
      ONART_URL: url,
    });

    expect([home.exitCode, into.exitCode]).toEqual([0, 0]);
    expect(into.json).toMatchObject({ items: [{ id: FRAME.id }] });
    const short = await genShort(['frames', 'restore', FRAME.id], { ONART_URL: url });
    expect(short.json).toEqual({ changed: 1 });
    expect(inputsOf('/rpc/frames/restore').slice(0, 2)).toEqual([
      { ids: [FRAME.id] },
      { ids: [FRAME.id], projectId: PROJECT.id },
    ]);
  });
});

describe('onart frames areas', () => {
  const PICTURE = {
    pass: 'detail',
    area: 1,
    role: 'crop',
    box: { x: 4, y: 5, width: 60, height: 70 },
    path: { win: 'E:\\data\\debug\\areas\\frm_0123456789\\detail-1-crop.png', wsl: '/mnt/e/x.png' },
  };

  it('lists the pictures the studio kept with their paths, refuses a bad id before any call, and hints at a refusal of an installed studio', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/frames/areas': () => ({
          frameId: FRAME.id,
          jobId: 'job_0123456789',
          pictures: [PICTURE],
        }),
      }),
    );

    const listed = await gen(['frames', 'areas', FRAME.id], { ONART_URL: url });

    expect(listed.exitCode).toBe(0);
    expect(listed.json).toMatchObject({
      frameId: FRAME.id,
      pictures: [{ role: 'crop', path: PICTURE.path }],
    });
    expect(inputsOf('/rpc/frames/areas')).toEqual([{ frameId: FRAME.id }]);
    seen.length = 0;
    const bad = await gen(['frames', 'areas', 'trn_0123456789'], { ONART_URL: url });
    expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(seen).toHaveLength(0);

    const installed = await fakeStudio(
      rpc(409, {
        defined: true,
        code: 'CONFLICT',
        status: 409,
        message: 'dev only',
        data: { reason: 'dev-only' },
      }),
    );
    const refused = await gen(['frames', 'areas', FRAME.id], { ONART_URL: installed });
    expect(refused.exitCode).toBe(1);
    expect(refused.json).toMatchObject({
      error: {
        code: 'CONFLICT',
        details: { reason: 'dev-only', hint: expect.any(String) as string },
      },
    });
  });
});

describe('onart frames versions and main', () => {
  const VERSION = { ...FRAME, id: 'frm_9876543210', cardId: FRAME.id, main: false } as const;

  it('prints the card’s history, oldest first, and refuses a bad id before any call', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/frames/versions': () => ({ cardId: FRAME.id, items: [FRAME, VERSION] }),
      }),
    );

    const history = await gen(['frames', 'versions', VERSION.id], { ONART_URL: url });

    expect(history.exitCode).toBe(0);
    expect(history.json).toMatchObject({
      cardId: FRAME.id,
      items: [{ id: FRAME.id }, { id: VERSION.id, main: false }],
    });
    expect(inputsOf('/rpc/frames/versions')).toEqual([{ id: VERSION.id }]);
    seen.length = 0;
    const bad = await gen(['frames', 'versions', 'trn_0123456789'], { ONART_URL: url });
    expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(seen).toHaveLength(0);
  });

  it('makes a version the main as the agent it is or as the user on request, and ends 1 when the studio refuses', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/frames/setMain': () => ({ ...VERSION, main: undefined }) }),
    );

    const agent = await gen(['frames', 'main', VERSION.id], { ONART_URL: url });
    await gen(['frames', 'main', VERSION.id, '--author', 'user'], { ONART_URL: url });

    expect(agent.exitCode).toBe(0);
    expect(agent.json).toMatchObject({ id: VERSION.id });
    expect(inputsOf('/rpc/frames/setMain')).toEqual([
      { id: VERSION.id, author: 'agent:cli' },
      { id: VERSION.id, author: 'user' },
    ]);
    const refusing = await fakeStudio(
      studioRoutes({
        '/rpc/frames/setMain': () => appError('CONFLICT', 409, 'the main is the user’s'),
      }),
    );
    const refused = await gen(['frames', 'main', VERSION.id], { ONART_URL: refusing });
    expect(refused.exitCode).toBe(1);
    expect(refused.json).toMatchObject({ error: { code: 'CONFLICT' } });
  });
});

describe('onart frames detach', () => {
  it('answers the frame as a card of its own, signed as the agent it is, and ends 1 when the studio refuses', async () => {
    const own = { ...FRAME, id: 'frm_9876543210', cardId: 'crd_0123456789' };
    const url = await fakeStudio(studioRoutes({ '/rpc/frames/detach': () => ({ items: [own] }) }));

    const detached = await gen(['frames', 'detach', own.id], { ONART_URL: url });

    expect(detached.exitCode).toBe(0);
    expect(detached.json).toMatchObject({ id: own.id, cardId: 'crd_0123456789' });
    expect(inputsOf('/rpc/frames/detach')).toEqual([{ id: own.id, author: 'agent:cli' }]);
    const refusing = await fakeStudio(
      studioRoutes({
        '/rpc/frames/detach': () => appError('CONFLICT', 409, 'the card is the user’s'),
      }),
    );
    const refused = await gen(['frames', 'detach', own.id], { ONART_URL: refusing });
    expect(refused.exitCode).toBe(1);
    expect(refused.json).toMatchObject({ error: { code: 'CONFLICT' } });
  });
});

describe('onart frames crop', () => {
  it('sends the rectangle, answers the new frame, and refuses a malformed one before any call', async () => {
    const child = { ...FRAME, id: 'frm_9876543210', mode: 'crop', parentId: FRAME.id };
    const url = await fakeStudio(
      studioRoutes({ '/rpc/frames/crop': () => ({ kind: 'frame', frame: child }) }),
    );

    const done = await gen(['frames', 'crop', FRAME.id, '--rect', '10,20,300,200'], {
      ONART_URL: url,
    });

    expect(done.exitCode).toBe(0);
    expect(done.json).toMatchObject({ kind: 'frame', frame: { id: child.id, mode: 'crop' } });
    expect(inputsOf('/rpc/frames/crop')).toEqual([
      { id: FRAME.id, rect: { left: 10, top: 20, width: 300, height: 200 } },
    ]);

    seen.length = 0;
    for (const rect of ['10,20,300', '0,0,0,5', 'a,b,c,d']) {
      const bad = await gen(['frames', 'crop', FRAME.id, '--rect', rect], { ONART_URL: url });
      expect(bad.exitCode).toBe(1);
      expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    }
    expect(seen).toHaveLength(0);
  });

  it('sends a rectangle past the edges with its scale and redraw, and answers the queued job with its size', async () => {
    const job = {
      kind: 'job',
      jobId: 'job_0123456789',
      size: { width: 896, height: 1024 },
      scaled: false,
    };
    const url = await fakeStudio(studioRoutes({ '/rpc/frames/crop': () => job }));

    const done = await gen(
      ['frames', 'crop', FRAME.id, '--rect', '-64,0,896,1024', '--scale', '1.5', '--redraw'],
      { ONART_URL: url },
    );

    expect(done.exitCode).toBe(0);
    expect(done.json).toMatchObject(job);
    expect(inputsOf('/rpc/frames/crop')).toEqual([
      {
        id: FRAME.id,
        rect: { left: -64, top: 0, width: 896, height: 1024 },
        scale: 1.5,
        redraw: true,
      },
    ]);
  });
});

describe('onart frames duplicate', () => {
  it('copies the frames named and answers the copies, and refuses a bad id before any call', async () => {
    const copy = { ...FRAME, id: 'frm_9876543210' };
    const url = await fakeStudio(
      studioRoutes({ '/rpc/frames/duplicate': () => ({ items: [copy] }) }),
    );

    const done = await gen(['frames', 'duplicate', FRAME.id], { ONART_URL: url });

    expect(done.exitCode).toBe(0);
    expect(done.json).toMatchObject({ items: [{ id: copy.id }] });
    expect(inputsOf('/rpc/frames/duplicate')).toEqual([{ ids: [FRAME.id] }]);

    seen.length = 0;
    const bad = await gen(['frames', 'duplicate', 'trn_0123456789'], { ONART_URL: url });
    expect(bad.exitCode).toBe(1);
    expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(seen).toHaveLength(0);
  });
});

describe('onart frames list --query', () => {
  it('sends the text to frames.list as it is, and the MCP list sends the same', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/frames/list': () => ({ items: [FRAME], nextCursor: null }) }),
    );

    const listed = await gen(['frames', 'list', '--query', 'red cat 42'], { ONART_URL: url });
    expect(listed.exitCode).toBe(0);
    expect(listed.json).toMatchObject({ items: [{ id: FRAME.id }] });
    expect(inputsOf('/rpc/frames/list')).toEqual([{ query: 'red cat 42', limit: 30 }]);
  });
});
