import { describe, expect, it } from 'vitest';

import { frameFilter } from './gallery-data.ts';

const WORKSPACE = 'wsp_0000000001' as const;
const view = {
  trash: false,
  favorites: false,
  collection: null,
  projectId: null,
  workspaceId: null,
  vote: undefined,
  author: undefined,
  query: '',
} as const;

describe('frameFilter', () => {
  it('asks «Кошик» for the workspace on screen (the favourites view is covered by the gallery page test)', () => {
    expect(frameFilter({ ...view, trash: true, workspaceId: WORKSPACE })).toEqual({
      projectId: null,
      trashed: true,
      workspaceId: WORKSPACE,
    });
  });

  it('waits for the workspace in those two views, and for the project in a project view', () => {
    expect(frameFilter({ ...view, favorites: true })).toBeNull();
    expect(frameFilter({ ...view, trash: true })).toBeNull();
    expect(frameFilter(view)).toBeNull();
  });

  it('asks «Обране» for the favourites of the workspace on screen, whatever their vote', () => {
    expect(frameFilter({ ...view, favorites: true, workspaceId: WORKSPACE })).toEqual({
      projectId: null,
      workspaceId: WORKSPACE,
      favorite: true,
      author: undefined,
    });
  });

  it('asks a project for its own frames only', () => {
    expect(frameFilter({ ...view, projectId: 'prj_0000000001', workspaceId: WORKSPACE })).toEqual({
      projectId: 'prj_0000000001',
      vote: undefined,
      author: undefined,
    });
  });
});

describe('frameFilter in a collection’s view', () => {
  it('asks for the collection alone: its id is its scope, so it needs no workspace and no project', () => {
    expect(frameFilter({ ...view, collection: 'col_0000000001' })).toEqual({
      projectId: null,
      collection: 'col_0000000001',
    });
  });
});

describe('frameFilter with a search text', () => {
  it('narrows every view by the text, and asks nothing while the view has nothing to ask', () => {
    expect(frameFilter({ ...view, collection: 'col_0000000001', query: 'cat' })).toEqual({
      projectId: null,
      collection: 'col_0000000001',
      query: 'cat',
    });
    expect(frameFilter({ ...view, trash: true, workspaceId: WORKSPACE, query: 'cat' })).toEqual({
      projectId: null,
      trashed: true,
      workspaceId: WORKSPACE,
      query: 'cat',
    });
    expect(frameFilter({ ...view, query: 'cat' })).toBeNull();
  });
});
