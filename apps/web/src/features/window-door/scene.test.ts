import { describe, expect, it } from 'vitest';

import { sceneOf } from './scene.ts';

import type { RouteFacts, SceneLists } from './scene.ts';
import type { Collection, Project, Workspace, WorkspaceId } from '@onart/contracts';

const ws = (id: string, kind: 'normal' | 'anonymous' = 'normal'): Workspace =>
  ({ id, name: id, kind }) as never;
const project = (id: string, workspaceId: string): Project =>
  ({ id, name: id, workspaceId }) as never;
const collection = (id: string, workspaceId: string): Collection =>
  ({ id, name: id, workspaceId }) as never;

const lists: SceneLists = {
  workspaces: [ws('wsp_0000000001'), ws('wsp_0000000002', 'anonymous')],
  projects: [
    project('prj_0000000001', 'wsp_0000000001'),
    project('prj_0000000002', 'wsp_0000000002'),
  ],
  collections: [collection('col_0000000001', 'wsp_0000000001')],
};
const route = (over: Partial<RouteFacts>): RouteFacts => ({
  name: 'project',
  projectId: null,
  collectionId: null,
  query: {},
  ...over,
});
const remembered = 'wsp_0000000001' as WorkspaceId;

describe('the scene of the window', () => {
  it('follows the project of the route, and reads the viewer and the settings from the query', () => {
    const scene = sceneOf(
      route({
        projectId: 'prj_0000000001',
        query: { frame: 'frm_0000000001', vs: 'frm_0000000002', settings: 'models' },
      }),
      lists,
      remembered,
    );
    expect(scene).toMatchObject({
      view: 'project',
      busy: false,
      frame: 'frm_0000000001',
      compare: 'frm_0000000002',
      settings: 'models',
    });
    expect(scene.workspace?.id).toBe('wsp_0000000001');
  });

  it('is busy on the anonymous session, on its project and on a side view that names it', () => {
    expect(sceneOf(route({ projectId: 'prj_0000000002' }), lists, remembered).busy).toBe(true);
    expect(
      sceneOf(route({ name: 'trash', query: { ws: 'wsp_0000000002' } }), lists, remembered).busy,
    ).toBe(true);
  });

  it('is busy while a list it depends on has not come, so a window never acts on what it cannot see', () => {
    const open = route({ projectId: 'prj_0000000001' });
    expect(sceneOf(open, { ...lists, projects: undefined }, remembered).busy).toBe(true);
    expect(sceneOf(open, { ...lists, workspaces: undefined }, remembered).busy).toBe(true);
  });
});
