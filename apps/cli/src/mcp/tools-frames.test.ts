import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { FRAME, PROJECT, WORKSPACE } from '../testing/fixtures.ts';
import { testTool } from './testing/tool-context.ts';
import { FRAMES_FIELDS, framesTool, runFrames } from './tools/frames.ts';

afterEach(stopFakeStudio);

const IMPORTED = {
  ...FRAME,
  id: 'frm_9999999999',
  origin: 'imported',
  author: 'user',
  parentId: null,
};

const PNG = Buffer.from('PNG-bytes');
const SHEET = { png: PNG.toString('base64'), width: 64, height: 36, frames: 2 };

const studio = (extra: Record<string, () => unknown> = {}) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/frames/list': () => ({ items: [FRAME], nextCursor: 'next' }),
      '/rpc/frames/get': () => FRAME,
      ...extra,
    }),
  );

describe('frames', () => {
  it('lists concise frames with a default limit of 20 and the cursor', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runFrames({}, tool);
    expect(outcome).toMatchObject({
      result: {
        nextCursor: 'next',
        frames: [{ id: FRAME.id, seed: 7, path: { wsl: '/mnt/e/out/main/coin_qwen21_s7.png' } }],
      },
    });
    const frame = (outcome as { result: { frames: object[] } }).result.frames[0];
    expect(frame).not.toHaveProperty('prompt');
    expect(inputsOf('/rpc/frames/list')).toEqual([{ limit: 20 }]);
  });

  it('passes the filters on, a project slug through its id', async () => {
    const { tool } = testTool(await studio());
    await runFrames(
      {
        project: 'demo',
        thread: 'thr_0123456789',
        turn: 'trn_0123456789',
        vote: 'not-dislike',
        author: 'user',
        query: 'red cat',
        limit: 5,
        cursor: 'c1',
      },
      tool,
    );
    expect(inputsOf('/rpc/frames/list')).toEqual([
      {
        projectId: PROJECT.id,
        threadId: 'thr_0123456789',
        turnId: 'trn_0123456789',
        vote: 'not-dislike',
        author: 'user',
        query: 'red cat',
        cursor: 'c1',
        limit: 5,
      },
    ]);
  });

  it('never ensures a thread: a slug is refused by the schema type and no threads.ensure is sent', async () => {
    const { tool } = testTool(await studio());
    expect(framesTool.input.safeParse({ thread: 'main' }).success).toBe(false);
    expect(framesTool.input.safeParse({ thread: 'thr_0123456789' }).success).toBe(true);
    await runFrames({ project: 'demo' }, tool);
    expect(inputsOf('/rpc/threads/ensure')).toHaveLength(0);
  });

  it('gets one frame, concise or full', async () => {
    const { tool } = testTool(await studio());
    const concise = await runFrames({ action: 'get', id: FRAME.id }, tool);
    expect(concise).toMatchObject({ result: { id: FRAME.id } });
    expect(concise).not.toHaveProperty('result.prompt');
    const full = await runFrames({ action: 'get', id: FRAME.id, detail: 'full' }, tool);
    expect(full).toMatchObject({ result: { prompt: 'a coin', files: { image: {} } } });
    expect(inputsOf('/rpc/frames/get')).toEqual([{ id: FRAME.id }, { id: FRAME.id }]);
  });

  it('gives an imported frame no seed, model or profile', async () => {
    const { tool } = testTool(await studio({ '/rpc/frames/get': () => IMPORTED }));
    const outcome = await runFrames({ action: 'get', id: 'frm_9999999999' }, tool);
    const frame = (outcome as { result: object }).result;
    expect(frame).toMatchObject({ id: 'frm_9999999999' });
    for (const key of ['seed', 'model', 'profile']) {
      expect(frame, key).not.toHaveProperty(key);
    }
  });

  it('caps the limit at 20 with detail full', async () => {
    const { tool } = testTool(await studio());
    expect(await runFrames({ detail: 'full', limit: 21 }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'INVALID_INPUT' },
    });
    expect(seen).toHaveLength(0);
    expect(await runFrames({ detail: 'full', limit: 20 }, tool)).toMatchObject({
      result: { frames: [{ prompt: 'a coin' }] },
    });
  });

  it('refuses every field outside its action row and a get without id, sending nothing', async () => {
    const { tool } = testTool(await studio());
    const strays: Record<string, Record<string, unknown>> = {
      list: { id: FRAME.id },
      get: { id: FRAME.id, project: 'demo' },
      sheet: { turn: 'trn_0123456789', limit: 3 },
      favorite: { ids: [FRAME.id], limit: 3 },
      duplicate: { ids: [FRAME.id], limit: 3 },
      crop: { id: FRAME.id, rect: { left: 0, top: 0, width: 1, height: 1 }, limit: 3 },
      versions: { id: FRAME.id, limit: 3 },
      main: { id: FRAME.id, limit: 3 },
      collections: { limit: 3 },
      collection_add: { name: 'People', limit: 3 },
      collection_rename: { collection: 'People', name: 'Styles', limit: 3 },
      collection_put: { collection: 'People', ids: [FRAME.id], limit: 3 },
      collection_take: { collection: 'People', ids: [FRAME.id], limit: 3 },
    };
    for (const action of Object.keys(FRAMES_FIELDS)) {
      expect(await runFrames({ action, ...strays[action] } as never, tool), action).toMatchObject({
        exitCode: 1,
        error: { code: 'INVALID_INPUT' },
      });
    }
    expect(await runFrames({ action: 'get' }, tool)).toMatchObject({
      exitCode: 1,
      error: { message: expect.stringContaining('id') as unknown },
    });
    expect(seen).toHaveLength(0);
  });

  it('turns NOT_FOUND for a frame or a project into exit 1', async () => {
    const { tool } = testTool(
      await studio({ '/rpc/frames/get': () => appError('NOT_FOUND', 404, 'no frame') }),
    );
    expect(await runFrames({ action: 'get', id: FRAME.id }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'NOT_FOUND' },
    });
    expect(await runFrames({ project: 'nope' }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'NOT_FOUND' },
    });
  });

  it('sheet carries the PNG of a turn as the picture and writes a file only when out is given', async () => {
    const { tool } = testTool(await studio({ '/rpc/turns/sheet': () => SHEET }));
    const bare = await runFrames({ action: 'sheet', turn: 'trn_0123456789' }, tool);
    expect(bare).toMatchObject({ result: { width: 64, height: 36, frames: 2 } });
    expect(bare).not.toHaveProperty('result.png');
    expect(bare).not.toHaveProperty('result.path');
    expect(Buffer.from((bare as { image: Uint8Array }).image).equals(PNG)).toBe(true);
    expect(inputsOf('/rpc/turns/sheet')).toEqual([{ id: 'trn_0123456789' }]);

    const dir = mkdtempSync(join(tmpdir(), 'mcp-sheet-'));
    try {
      const out = join(dir, 'sheet.png');
      const saved = await runFrames({ action: 'sheet', turn: 'trn_0123456789', out }, tool);
      expect(saved).toMatchObject({ result: { path: { win: out } } });
      expect(readFileSync(out).equals(PNG)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('sheet takes frames by ids, and refuses neither or both of turn and ids and a relative out', async () => {
    const { tool } = testTool(await studio({ '/rpc/turns/sheet': () => SHEET }));
    expect(await runFrames({ action: 'sheet', ids: [FRAME.id] }, tool)).toMatchObject({
      result: { frames: 2 },
    });
    expect(inputsOf('/rpc/turns/sheet')).toEqual([{ frameIds: [FRAME.id] }]);
    for (const input of [
      { action: 'sheet' as const },
      { action: 'sheet' as const, turn: 'trn_0123456789' as const, ids: [FRAME.id] },
      { action: 'sheet' as const, ids: [FRAME.id], out: 'sheet.png' },
    ]) {
      expect(await runFrames(input, tool)).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    }
    expect(inputsOf('/rpc/turns/sheet')).toHaveLength(1);
  });
});

describe('frames favorite', () => {
  it('puts frames in «Обране» or takes them out with off, and list passes the filter on', async () => {
    const { tool } = testTool(
      await studio({ '/rpc/frames/favorite': () => ({ items: [{ ...FRAME, favorite: true }] }) }),
    );
    expect(await runFrames({ action: 'favorite', ids: [FRAME.id] }, tool)).toMatchObject({
      result: { items: [{ id: FRAME.id, favorite: true }] },
    });
    await runFrames({ action: 'favorite', ids: [FRAME.id], off: true }, tool);
    expect(inputsOf('/rpc/frames/favorite')).toEqual([
      { ids: [FRAME.id], favorite: true },
      { ids: [FRAME.id], favorite: false },
    ]);
    await runFrames({ favorite: true }, tool);
    expect(inputsOf('/rpc/frames/list')).toEqual([{ favorite: true, limit: 20 }]);
  });
});

describe('frames duplicate', () => {
  it('copies the frames named and answers the copies; it needs ids', async () => {
    const copy = { ...FRAME, id: 'frm_9876543210' };
    const { tool } = testTool(await studio({ '/rpc/frames/duplicate': () => ({ items: [copy] }) }));

    expect(await runFrames({ action: 'duplicate', ids: [FRAME.id] }, tool)).toMatchObject({
      result: { items: [{ id: copy.id }] },
    });
    expect(inputsOf('/rpc/frames/duplicate')).toEqual([{ ids: [FRAME.id] }]);
    expect(await runFrames({ action: 'duplicate' }, tool)).toMatchObject({
      error: { code: 'INVALID_INPUT' },
    });
    expect(inputsOf('/rpc/frames/duplicate')).toHaveLength(1);
  });
});

describe('frames crop', () => {
  it('cuts the rectangle and answers the new frame; it needs id and rect', async () => {
    const child = { ...FRAME, id: 'frm_9876543210', mode: 'crop', parentId: FRAME.id };
    const { tool } = testTool(
      await studio({ '/rpc/frames/crop': () => ({ kind: 'frame', frame: child }) }),
    );
    const rect = { left: 1, top: 2, width: 30, height: 40 };

    expect(await runFrames({ action: 'crop', id: FRAME.id, rect }, tool)).toMatchObject({
      result: { kind: 'frame', frame: { id: child.id } },
    });
    expect(inputsOf('/rpc/frames/crop')).toEqual([{ id: FRAME.id, rect }]);
    expect(await runFrames({ action: 'crop', id: FRAME.id }, tool)).toMatchObject({
      error: { code: 'INVALID_INPUT' },
    });
    expect(inputsOf('/rpc/frames/crop')).toHaveLength(1);
  });

  it('sends a rectangle past the edges with its scale and answers the queued job', async () => {
    const job = {
      kind: 'job',
      jobId: 'job_0123456789',
      size: { width: 896, height: 1024 },
      scaled: false,
    };
    const { tool } = testTool(await studio({ '/rpc/frames/crop': () => job }));
    const rect = { left: -64, top: 0, width: 896, height: 1024 };

    expect(
      await runFrames({ action: 'crop', id: FRAME.id, rect, scale: 2, redraw: true }, tool),
    ).toMatchObject({ result: job });
    expect(inputsOf('/rpc/frames/crop')).toEqual([{ id: FRAME.id, rect, scale: 2, redraw: true }]);
  });
});

describe('frames versions and main', () => {
  const VERSION = {
    ...FRAME,
    id: 'frm_9876543210',
    cardId: FRAME.id,
    main: false,
    versionCount: 2,
  } as const;

  it('versions answers the card with concise frames, and list passes versions on', async () => {
    const { tool } = testTool(
      await studio({
        '/rpc/frames/versions': () => ({ cardId: FRAME.id, items: [FRAME, VERSION] }),
      }),
    );

    const outcome = await runFrames({ action: 'versions', id: VERSION.id }, tool);

    expect(outcome).toMatchObject({
      result: {
        cardId: FRAME.id,
        frames: [
          { id: FRAME.id },
          { id: VERSION.id, cardId: FRAME.id, main: false, versionCount: 2 },
        ],
      },
    });
    const first = (outcome as { result: { frames: object[] } }).result.frames[0];
    expect(first).not.toHaveProperty('main');
    expect(first).not.toHaveProperty('prompt');
    expect(inputsOf('/rpc/frames/versions')).toEqual([{ id: VERSION.id }]);
    await runFrames({ versions: 'all', project: 'demo' }, tool);
    expect(inputsOf('/rpc/frames/list')).toEqual([
      { projectId: PROJECT.id, versions: 'all', limit: 20 },
    ]);
  });

  it('main makes the version the main as the agent that calls, and a user-card refusal is exit 1', async () => {
    const { tool } = testTool(await studio({ '/rpc/frames/setMain': () => FRAME }));

    expect(await runFrames({ action: 'main', id: FRAME.id }, tool)).toMatchObject({
      result: { id: FRAME.id },
    });
    expect(inputsOf('/rpc/frames/setMain')).toEqual([{ id: FRAME.id, author: 'agent:tester' }]);

    const refused = testTool(
      await studio({ '/rpc/frames/setMain': () => appError('CONFLICT', 409, 'the user’s card') }),
    );
    expect(await runFrames({ action: 'main', id: FRAME.id }, refused.tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'CONFLICT' },
    });
    expect(await runFrames({ action: 'main' }, tool)).toMatchObject({
      exitCode: 1,
      error: { message: expect.stringContaining('id') as unknown },
    });
  });
});

describe('frames detach', () => {
  it('releases a version as the agent that calls and answers the frame', async () => {
    const own = { ...FRAME, cardId: 'crd_0123456789' };
    const { tool } = testTool(await studio({ '/rpc/frames/detach': () => ({ items: [own] }) }));

    expect(await runFrames({ action: 'detach', id: FRAME.id }, tool)).toMatchObject({
      result: { id: FRAME.id, cardId: 'crd_0123456789' },
    });
    expect(inputsOf('/rpc/frames/detach')).toEqual([{ id: FRAME.id, author: 'agent:tester' }]);
    expect(await runFrames({ action: 'detach' }, tool)).toMatchObject({ exitCode: 1 });
  });
});

describe('frames collections', () => {
  const COLLECTION = {
    id: 'col_0123456789',
    workspaceId: WORKSPACE.id,
    name: 'People',
    count: 1,
    createdAt: '2026-11-04T09:00:00.000Z',
  };
  const collections = () =>
    studio({
      '/rpc/collections/list': () => [COLLECTION],
      '/rpc/collections/add': () => ({ ...COLLECTION, count: 0 }),
      '/rpc/collections/rename': () => ({ ...COLLECTION, name: 'Heroes' }),
      '/rpc/collections/put': () => ({ collection: COLLECTION, changed: [FRAME.id] }),
      '/rpc/collections/take': () => ({
        collection: { ...COLLECTION, count: 0 },
        changed: [FRAME.id],
      }),
    });

  it('lists, adds, puts and takes, a collection by name, and list reads one back', async () => {
    const { tool } = testTool(await collections());
    expect(await runFrames({ action: 'collections' }, tool)).toMatchObject({
      result: { collections: [{ name: 'People', count: 1 }] },
    });
    expect(await runFrames({ action: 'collection_add', name: 'Styles' }, tool)).toMatchObject({
      result: { count: 0 },
    });
    expect(
      await runFrames({ action: 'collection_put', collection: 'people', ids: [FRAME.id] }, tool),
    ).toMatchObject({ result: { changed: [FRAME.id] } });
    await runFrames(
      { action: 'collection_take', collection: COLLECTION.id, ids: [FRAME.id] },
      tool,
    );
    await runFrames({ collection: 'People' }, tool);
    expect(inputsOf('/rpc/collections/add')).toEqual([{ name: 'Styles' }]);
    expect(inputsOf('/rpc/collections/put')).toEqual([{ id: COLLECTION.id, frameIds: [FRAME.id] }]);
    expect(inputsOf('/rpc/collections/take')).toEqual([
      { id: COLLECTION.id, frameIds: [FRAME.id] },
    ]);
    expect(inputsOf('/rpc/frames/list')).toEqual([{ collection: COLLECTION.id, limit: 20 }]);
  });

  it('renames a collection by its name', async () => {
    const { tool } = testTool(await collections());
    expect(
      await runFrames({ action: 'collection_rename', collection: 'people', name: 'Heroes' }, tool),
    ).toMatchObject({ result: { name: 'Heroes' } });
    expect(inputsOf('/rpc/collections/rename')).toEqual([{ id: COLLECTION.id, name: 'Heroes' }]);
    expect(await runFrames({ action: 'collection_rename', name: 'Heroes' }, tool)).toMatchObject({
      exitCode: 1,
    });
    expect(
      await runFrames({ action: 'collection_rename', collection: 'People' }, tool),
    ).toMatchObject({
      exitCode: 1,
    });
    expect(inputsOf('/rpc/collections/rename')).toHaveLength(1);
  });

  it('refuses a list with a workspace and no collection instead of ignoring the workspace', async () => {
    const { tool } = testTool(await collections());
    expect(await runFrames({ action: 'list', workspace: 'Client' }, tool)).toMatchObject({
      exitCode: 1,
      error: { details: { field: 'workspace' } },
    });
    expect(inputsOf('/rpc/frames/list')).toEqual([]);
  });

  it('refuses a missing field and an unknown collection before any change', async () => {
    const { tool } = testTool(await collections());
    expect(await runFrames({ action: 'collection_add' }, tool)).toMatchObject({ exitCode: 1 });
    expect(await runFrames({ action: 'collection_put', collection: 'People' }, tool)).toMatchObject(
      {
        exitCode: 1,
      },
    );
    expect(
      await runFrames({ action: 'collection_put', collection: 'Missing', ids: [FRAME.id] }, tool),
    ).toMatchObject({ exitCode: 1, error: { code: 'NOT_FOUND' } });
    expect(inputsOf('/rpc/collections/put')).toEqual([]);
  });
});
