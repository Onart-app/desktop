import { afterEach, describe, expect, it } from 'vitest';

import { runWorkspaces } from './mcp/tools/workspaces.ts';
import { testTool } from './mcp/testing/tool-context.ts';
import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { PROJECT, WORKSPACE } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const WORK = {
  ...WORKSPACE,
  id: 'wsp_0000000001',
  name: 'Work',
  position: 1,
  folder: 'robota',
} as const;
const OWN = { win: 'E:\\Fern', wsl: '/mnt/e/Fern' };
const SETTINGS = {
  llm: {
    baseUrl: 'http://127.0.0.1:8080/v1',
    apiKeySet: false,
    temperature: 0.4,
    source: 'external',
  },
  network: { allowedHosts: [], lan: true, port: 9240 },
  paths: {},
  devices: { textEncoder: {} },
  models: { variants: {} },
  pathsInForce: { engine: 'E:\\engine', gallery: 'E:\\gallery' },
  networkInForce: { lan: true, port: 9240, phoneUrls: [], pinned: false },
};

const studio = (answer: object) =>
  fakeStudio(
    studioRoutes({
      '/rpc/workspaces/list': () => [WORKSPACE, WORK],
      '/rpc/workspaces/setStorage': () => answer,
      '/rpc/settings/get': () => SETTINGS,
    }),
  );

describe('onart workspace place', () => {
  it('sets the folder of the workspace named in any letter case, translating a WSL path, and answers the place', async () => {
    const url = await studio({ ...WORK, storageRoot: OWN });

    const { exitCode, json } = await gen(['workspace', 'place', 'WORK', '/mnt/e/Fern'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ id: WORK.id, storageRoot: OWN, place: 'E:\\Fern' });
    expect(inputsOf('/rpc/workspaces/setStorage')).toEqual([{ id: WORK.id, root: 'E:\\Fern' }]);
  });

  it('goes back to the default with --default, answering the subfolder of the gallery', async () => {
    const url = await studio({ ...WORK, storageRoot: null });

    const { json } = await gen(['workspace', 'place', 'Work', '--default'], { ONART_URL: url });

    expect(json).toMatchObject({ place: 'E:\\gallery\\robota' });
    expect(inputsOf('/rpc/workspaces/setStorage')).toEqual([{ id: WORK.id, root: null }]);
  });

  it('wants exactly one of a folder and --default, and calls nothing otherwise', async () => {
    const url = await studio({ ...WORK });

    const none = await gen(['workspace', 'place', 'Work'], { ONART_URL: url });
    const both = await gen(['workspace', 'place', 'Work', 'E:\\x', '--default'], {
      ONART_URL: url,
    });

    expect([none.exitCode, both.exitCode]).toEqual([1, 1]);
    expect(inputsOf('/rpc/workspaces/setStorage')).toHaveLength(0);
  });
});

describe('onart project add without --root', () => {
  it('sends no root, so the studio makes the folder in the workspace place', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/add': () => PROJECT,
      }),
    );

    const { exitCode } = await gen(['project', 'add', 'demo'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/projects/add')).toEqual([{ slug: 'demo' }]);
  });
});

describe('MCP workspaces place', () => {
  it('sets the root or goes back to the default, and refuses a relative root or a call with neither', async () => {
    const { tool } = testTool(await studio({ ...WORK, storageRoot: OWN }));

    expect(
      await runWorkspaces({ action: 'place', name: 'work', root: 'E:\\Fern' }, tool),
    ).toMatchObject({ exitCode: 0 });
    expect(
      await runWorkspaces({ action: 'place', name: 'Work', default: true }, tool),
    ).toMatchObject({ exitCode: 0 });
    expect(inputsOf('/rpc/workspaces/setStorage')).toEqual([
      { id: WORK.id, root: 'E:\\Fern' },
      { id: WORK.id, root: null },
    ]);
    expect(
      await runWorkspaces({ action: 'place', name: 'Work', root: 'relative/dir' }, tool),
    ).toMatchObject({ exitCode: 1 });
    expect(await runWorkspaces({ action: 'place', name: 'Work' }, tool)).toMatchObject({
      exitCode: 1,
    });
    expect(inputsOf('/rpc/workspaces/setStorage')).toHaveLength(2);
  });
});
