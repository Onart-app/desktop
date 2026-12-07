import { pathPairFromWindows } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { WORKSPACE } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

describe('onart workspace look', () => {
  const WORK = { ...WORKSPACE, id: 'wsp_0000000001', name: 'Work', position: 1 } as const;

  it('sets the look of the workspace named in any letter case, `default` resetting one, and refuses an unknown name', async () => {
    const styled = { ...WORK, icon: 'camera', color: null } as const;
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/workspaces/list': () => [WORKSPACE, WORK],
        '/rpc/workspaces/setLook': () => styled,
      }),
    );

    const done = await gen(
      ['workspace', 'look', 'WORK', '--icon', 'camera', '--color', 'default'],
      {
        ONART_URL: url,
      },
    );
    expect(done.json).toEqual(styled);
    expect(inputsOf('/rpc/workspaces/setLook')).toEqual([
      { id: WORK.id, icon: 'camera', color: null },
    ]);

    const refused = await gen(['workspace', 'look', 'Work', '--color', 'magenta'], {
      ONART_URL: url,
    });
    expect(refused.exitCode).toBe(1);
    expect(inputsOf('/rpc/workspaces/setLook')).toHaveLength(1);
  });

  it('takes any Material Symbols icon as material:<name> and refuses one that is no icon name', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/workspaces/list': () => [WORKSPACE, WORK],
        '/rpc/workspaces/setLook': () => ({ ...WORK, icon: 'material:flight' }),
      }),
    );

    const done = await gen(['workspace', 'look', 'Work', '--icon', 'material:flight'], {
      ONART_URL: url,
    });
    expect(done.exitCode).toBe(0);
    expect(inputsOf('/rpc/workspaces/setLook')).toEqual([{ id: WORK.id, icon: 'material:flight' }]);

    const refused = await gen(['workspace', 'look', 'Work', '--icon', 'material:Fly Away'], {
      ONART_URL: url,
    });
    expect(refused.exitCode).toBe(1);
    expect(inputsOf('/rpc/workspaces/setLook')).toHaveLength(1);
  });
});

describe('onart workspace order', () => {
  const WORK = { ...WORKSPACE, id: 'wsp_0000000001', name: 'Work', position: 1 } as const;

  it('places a workspace by name first, last, before or after another, and refuses no place, two places or an unknown name before any call', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/workspaces/list': () => [WORKSPACE, WORK],
        '/rpc/workspaces/order': () => WORK,
      }),
    );

    expect(
      (await gen(['workspace', 'order', 'WORK', '--first'], { ONART_URL: url })).exitCode,
    ).toBe(0);
    await gen(['workspace', 'order', 'Work', '--last'], { ONART_URL: url });
    await gen(['workspace', 'order', 'Work', '--before', 'main'], { ONART_URL: url });
    await gen(['workspace', 'order', 'Work', '--after', 'Main'], { ONART_URL: url });
    expect(inputsOf('/rpc/workspaces/order')).toEqual([
      { id: WORK.id, to: 'first' },
      { id: WORK.id, to: 'last' },
      { id: WORK.id, before: WORKSPACE.id },
      { id: WORK.id, after: WORKSPACE.id },
    ]);

    for (const args of [
      ['workspace', 'order', 'Work'],
      ['workspace', 'order', 'Work', '--first', '--last'],
      ['workspace', 'order', 'None', '--first'],
    ]) {
      expect((await gen(args, { ONART_URL: url })).exitCode, args.join(' ')).toBe(1);
    }
    expect(inputsOf('/rpc/workspaces/order')).toHaveLength(4);
  });
});

describe('onart workspace show', () => {
  const WORK = { ...WORKSPACE, id: 'wsp_0000000001', name: 'Work', position: 1 } as const;
  const CONTENTS = {
    projects: 2,
    frames: 5,
    trashed: 1,
    refs: 3,
    texts: 4,
    selections: 2,
    notes: 1,
    projectNotes: 1,
    trashNotes: 0,
    outside: [{ name: 'fern', outputRoot: pathPairFromWindows('D:\\fern') }],
  } as const;

  it('reads what the workspace named in any letter case holds, and refuses an unknown name', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/workspaces/list': () => [WORKSPACE, WORK],
        '/rpc/workspaces/contents': () => CONTENTS,
      }),
    );

    const shown = await gen(['workspace', 'show', 'WORK'], { ONART_URL: url });
    expect(shown.json).toEqual({ id: WORK.id, name: 'Work', ...CONTENTS });
    expect(inputsOf('/rpc/workspaces/contents')).toEqual([{ id: WORK.id }]);

    const refused = await gen(['workspace', 'show', 'None'], { ONART_URL: url });
    expect(refused.exitCode).toBe(1);
    expect(inputsOf('/rpc/workspaces/contents')).toHaveLength(1);
  });
});
