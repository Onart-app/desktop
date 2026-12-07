import { afterEach, describe, expect, it } from 'vitest';

import {
  fakeStudio,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { PROJECT, WORKSPACE } from '../testing/fixtures.ts';
import { testTool } from './testing/tool-context.ts';
import { runProjects } from './tools/projects.ts';
import { runWorkspaces } from './tools/workspaces.ts';

afterEach(stopFakeStudio);

const WORK = { ...WORKSPACE, id: 'wsp_0000000001', name: 'Work', position: 1 } as const;

const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/workspaces/list': () => [WORKSPACE, WORK],
      '/rpc/workspaces/add': () => WORK,
      '/rpc/workspaces/setLook': () => ({ ...WORK, icon: 'gem', color: 'teal' }),
      '/rpc/workspaces/moveProject': () => ({ ...PROJECT, workspaceId: WORK.id }),
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/projects/add': () => PROJECT,
    }),
  );

describe('workspaces', () => {
  it('lists by default and adds a workspace by name', async () => {
    const { tool } = testTool(await studio());

    expect(await runWorkspaces({}, tool)).toMatchObject({
      result: { workspaces: [{ name: 'Main' }, { name: 'Work' }] },
    });
    expect(await runWorkspaces({ action: 'add', name: 'Work' }, tool)).toMatchObject({
      exitCode: 0,
      result: { name: 'Work' },
    });
    expect(inputsOf('/rpc/workspaces/add')).toEqual([{ name: 'Work' }]);
  });

  it('sets a workspace look by name, and refuses a look with neither icon nor colour', async () => {
    const { tool } = testTool(await studio());

    expect(
      await runWorkspaces({ action: 'look', name: 'work', icon: 'gem', color: 'teal' }, tool),
    ).toMatchObject({ exitCode: 0 });
    expect(inputsOf('/rpc/workspaces/setLook')).toEqual([
      { id: WORK.id, icon: 'gem', color: 'teal' },
    ]);
    expect(await runWorkspaces({ action: 'look', name: 'Work' }, tool)).toMatchObject({
      exitCode: 1,
    });
    expect(inputsOf('/rpc/workspaces/setLook')).toHaveLength(1);
  });

  it('reads what a workspace holds by name', async () => {
    const contents = {
      projects: 1,
      frames: 2,
      trashed: 0,
      refs: 0,
      texts: 1,
      selections: 2,
      notes: 3,
      projectNotes: 1,
      trashNotes: 0,
      outside: [],
    };
    const { tool } = testTool(
      await fakeStudio(
        studioRoutes({
          '/rpc/workspaces/list': () => [WORKSPACE, WORK],
          '/rpc/workspaces/contents': () => contents,
        }),
      ),
    );

    expect(await runWorkspaces({ action: 'contents', name: 'work' }, tool)).toMatchObject({
      exitCode: 0,
      result: { id: WORK.id, ...contents },
    });
    expect(inputsOf('/rpc/workspaces/contents')).toEqual([{ id: WORK.id }]);
    expect(await runWorkspaces({ action: 'contents' }, tool)).toMatchObject({ exitCode: 1 });
    expect(await runWorkspaces({ action: 'contents', name: 'x', icon: 'gem' }, tool)).toMatchObject(
      {
        exitCode: 1,
      },
    );
  });

  it('reads what a project holds by slug, as the command does', async () => {
    const counts = { frames: 4, refs: 2, texts: 3 };
    const { tool } = testTool(
      await fakeStudio(
        studioRoutes({
          '/rpc/projects/list': () => [PROJECT],
          '/rpc/projects/contents': () => counts,
        }),
      ),
    );

    expect(await runProjects({ action: 'contents', slug: PROJECT.slug }, tool)).toMatchObject({
      exitCode: 0,
      result: { id: PROJECT.id, ...counts },
    });
    expect(inputsOf('/rpc/projects/contents')).toEqual([{ id: PROJECT.id }]);
    expect(await runProjects({ action: 'contents' }, tool)).toMatchObject({ exitCode: 1 });
  });

  it('places a workspace in the user’s order like the command', async () => {
    const { tool } = testTool(
      await fakeStudio(
        studioRoutes({
          '/rpc/workspaces/list': () => [WORKSPACE, WORK],
          '/rpc/workspaces/order': () => WORK,
        }),
      ),
    );

    expect(await runWorkspaces({ action: 'order', name: 'work', to: 'first' }, tool)).toMatchObject(
      { exitCode: 0, result: { id: WORK.id } },
    );
    await runWorkspaces({ action: 'order', name: 'Work', after: 'Main' }, tool);
    expect(inputsOf('/rpc/workspaces/order')).toEqual([
      { id: WORK.id, to: 'first' },
      { id: WORK.id, after: WORKSPACE.id },
    ]);
    expect(await runWorkspaces({ action: 'order', name: 'Work' }, tool)).toMatchObject({
      exitCode: 1,
    });
  });

  it('refuses a field outside the action row and a missing name, sending nothing', async () => {
    const { tool } = testTool(await studio());

    expect(await runWorkspaces({ action: 'list', name: 'x' }, tool)).toMatchObject({ exitCode: 1 });
    expect(await runWorkspaces({ action: 'add' }, tool)).toMatchObject({ exitCode: 1 });
    expect(seen).toHaveLength(0);
  });
});

describe('projects with a workspace', () => {
  it('adds a project to the named workspace and moves one', async () => {
    const { tool } = testTool(await studio());

    await runProjects({ action: 'add', slug: 'demo', root: '/mnt/e/out', workspace: 'work' }, tool);
    const moved = await runProjects({ action: 'move', slug: 'demo', workspace: 'Work' }, tool);

    expect(moved).toMatchObject({ exitCode: 0, result: { workspaceId: WORK.id } });
    expect(inputsOf('/rpc/projects/add')).toEqual([
      { slug: 'demo', outputRoot: 'E:\\out', workspaceId: WORK.id },
    ]);
    expect(inputsOf('/rpc/workspaces/moveProject')).toEqual([
      { projectId: PROJECT.id, workspaceId: WORK.id },
    ]);
  });
});
