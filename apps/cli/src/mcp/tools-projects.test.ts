import { afterEach, describe, expect, it } from 'vitest';

import { CLIENT_HEADER } from '@onart/contracts';

import {
  fakeStudio,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { PROJECT } from '../testing/fixtures.ts';
import { testTool } from './testing/tool-context.ts';
import { PROJECTS_FIELDS, runProjects } from './tools/projects.ts';

afterEach(stopFakeStudio);

const studio = (extra: Record<string, () => unknown> = {}) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/projects/add': () => PROJECT,
      ...extra,
    }),
  );

describe('projects', () => {
  it('lists the projects by default, as the mcp client', async () => {
    const { tool } = testTool(await studio());
    expect(await runProjects({}, tool)).toMatchObject({ result: { projects: [{ slug: 'demo' }] } });
    expect(seen[0]?.headers[CLIENT_HEADER]).toBe('mcp');
  });

  it('adds a project with a WSL root translated to the Windows form', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runProjects(
      { action: 'add', slug: 'demo', root: '/mnt/e/out', name: 'Demo', model: 'qwen-image-2.1' },
      tool,
    );
    expect(outcome).toMatchObject({ exitCode: 0, result: { slug: 'demo' } });
    expect(inputsOf('/rpc/projects/add')).toEqual([
      { slug: 'demo', outputRoot: 'E:\\out', name: 'Demo', defaultModel: 'qwen-image-2.1' },
    ]);
  });

  it('relocates a project to a folder, as onart does', async () => {
    const { tool } = testTool(
      await studio({
        '/rpc/projects/relocate': () => ({
          project: PROJECT,
          frames: 2,
          found: 2,
          sidecars: 2,
          failedSidecars: [],
        }),
      }),
    );
    const outcome = await runProjects(
      { action: 'relocate', slug: 'demo', root: '/mnt/e/Fern' },
      tool,
    );
    expect(outcome).toMatchObject({ exitCode: 0, result: { frames: 2, found: 2 } });
    expect(inputsOf('/rpc/projects/relocate')).toEqual([
      { id: PROJECT.id, outputRoot: 'E:\\Fern' },
    ]);
    expect(
      await runProjects({ action: 'relocate', slug: 'demo', root: 'Fern' }, tool),
    ).toMatchObject({
      exitCode: 1,
    });
  });

  it('sends a project to the trash and brings it back, as onart does', async () => {
    const { tool } = testTool(
      await studio({
        '/rpc/projects/delete': () => ({ id: PROJECT.id, frames: 0, assets: 0, trashed: [] }),
        '/rpc/projects/undelete': () => PROJECT,
      }),
    );

    expect(await runProjects({ action: 'delete', slug: 'demo' }, tool)).toMatchObject({
      exitCode: 0,
      result: { id: PROJECT.id, slug: 'demo' },
    });
    expect(await runProjects({ action: 'undelete', id: PROJECT.id }, tool)).toMatchObject({
      exitCode: 0,
      result: { slug: 'demo' },
    });
    expect(inputsOf('/rpc/projects/delete')).toEqual([{ id: PROJECT.id, author: tool.author }]);
    expect(inputsOf('/rpc/projects/undelete')).toEqual([{ id: PROJECT.id }]);
  });

  it('refuses a relative root before any call', async () => {
    const { tool } = testTool(await studio());
    expect(await runProjects({ action: 'add', slug: 'demo', root: 'out' }, tool)).toMatchObject({
      exitCode: 1,
      error: {
        code: 'INVALID_INPUT',
        message: expect.stringContaining('absolute path') as unknown,
      },
    });
    expect(seen).toHaveLength(0);
  });

  it('refuses a field outside the action row and a missing required one, sending nothing', async () => {
    const { tool } = testTool(await studio());
    const strays: Record<string, Record<string, unknown>> = {
      list: { slug: 'x' },
      add: { slug: 'x', root: '/mnt/e/x', stop: true },
      relocate: { slug: 'x', root: '/mnt/e/x', name: 'n' },
      delete: { slug: 'x', id: PROJECT.id },
      undelete: { id: PROJECT.id, slug: 'x' },
    };
    for (const action of Object.keys(PROJECTS_FIELDS)) {
      const outcome = await runProjects({ action, ...strays[action] } as never, tool);
      expect(outcome, action).toMatchObject({ exitCode: 1, error: { code: 'INVALID_INPUT' } });
    }
    expect(await runProjects({ action: 'relocate', slug: 'x' }, tool)).toMatchObject({
      exitCode: 1,
      error: { message: expect.stringContaining('root') as unknown },
    });
    expect(seen).toHaveLength(0);
  });
});
