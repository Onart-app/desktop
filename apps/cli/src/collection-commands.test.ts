import { afterEach, describe, expect, it } from 'vitest';

import {
  fakeStudio,
  gen,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { FRAME, WORKSPACE } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const COLLECTION = {
  id: 'col_0123456789',
  workspaceId: WORKSPACE.id,
  name: 'People',
  count: 2,
  createdAt: '2026-11-04T09:00:00.000Z',
};
const OTHER = {
  ...COLLECTION,
  id: 'col_9876543210',
  workspaceId: 'wsp_bbbbbbbbbb',
  name: 'Others',
};

const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/collections/list': () => [COLLECTION, OTHER],
      '/rpc/collections/add': () => ({ ...COLLECTION, count: 0 }),
      '/rpc/collections/rename': () => ({ ...COLLECTION, name: 'Heroes' }),
      '/rpc/collections/put': () => ({ collection: COLLECTION, changed: [FRAME.id] }),
      '/rpc/collections/take': () => ({ collection: COLLECTION, changed: [] }),
    }),
  );

describe('onart collection', () => {
  it('lists the collections and adds one to a workspace by its name', async () => {
    const url = await studio();
    const list = await gen(['collection', 'list'], { ONART_URL: url });
    expect(list.json).toMatchObject({ collections: [{ id: COLLECTION.id }, { id: OTHER.id }] });
    const add = await gen(['collection', 'add', 'Styles', '--workspace', WORKSPACE.name], {
      ONART_URL: url,
    });
    expect(add.exitCode).toBe(0);
    expect(inputsOf('/rpc/collections/add')).toEqual([
      { name: 'Styles', workspaceId: WORKSPACE.id },
    ]);
  });

  it('renames a collection named by its name, in a workspace or in all of them', async () => {
    const url = await studio();
    const renamed = await gen(['collection', 'rename', 'people', 'Heroes'], { ONART_URL: url });
    expect(renamed.json).toMatchObject({ id: COLLECTION.id, name: 'Heroes' });
    await gen(['collection', 'rename', COLLECTION.id, 'Heroes', '--workspace', WORKSPACE.name], {
      ONART_URL: url,
    });
    expect(inputsOf('/rpc/collections/rename')).toEqual([
      { id: COLLECTION.id, name: 'Heroes' },
      { id: COLLECTION.id, name: 'Heroes' },
    ]);
    const unknown = await gen(['collection', 'rename', 'Missing', 'X'], { ONART_URL: url });
    expect(unknown.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('puts and takes frames, the collection named by its id or, in a workspace, by its name', async () => {
    const url = await studio();
    const put = await gen(['collection', 'put', COLLECTION.id, FRAME.id], { ONART_URL: url });
    expect(put.json).toMatchObject({ changed: [FRAME.id] });
    await gen(['collection', 'take', 'people', FRAME.id, '--workspace', WORKSPACE.name], {
      ONART_URL: url,
    });
    expect(inputsOf('/rpc/collections/put')).toEqual([{ id: COLLECTION.id, frameIds: [FRAME.id] }]);
    expect(inputsOf('/rpc/collections/take')).toEqual([
      { id: COLLECTION.id, frameIds: [FRAME.id] },
    ]);
  });

  it('refuses a name two workspaces hold, an unknown collection and a bad frame id before any change', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/collections/list': () => [COLLECTION, { ...OTHER, name: 'PEOPLE' }],
        '/rpc/collections/put': () => ({ collection: COLLECTION, changed: [] }),
      }),
    );
    const several = await gen(['collection', 'put', 'People', FRAME.id], { ONART_URL: url });
    expect(several).toMatchObject({ exitCode: 1 });
    expect(several.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    const unknown = await gen(['collection', 'put', 'Missing', FRAME.id], { ONART_URL: url });
    expect(unknown.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
    seen.length = 0;
    const bad = await gen(['collection', 'put', COLLECTION.id, 'trn_0123456789'], {
      ONART_URL: url,
    });
    expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(seen).toHaveLength(0);
    expect(inputsOf('/rpc/collections/put')).toEqual([]);
  });
});
