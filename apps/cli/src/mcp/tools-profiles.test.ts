import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, inputsOf, stopFakeStudio, studioRoutes } from '../testing/fake-studio.ts';
import { PROFILE_MODEL, SAVED_PROFILE } from '../testing/fixtures.ts';
import { testTool } from './testing/tool-context.ts';
import { runProfiles } from './tools/profiles.ts';
import { TOOLS } from './server.ts';

afterEach(stopFakeStudio);

const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/models/list': () => [PROFILE_MODEL],
      '/rpc/profiles/list': () => [SAVED_PROFILE],
      '/rpc/profiles/save': (input) => ({
        ...SAVED_PROFILE,
        id: 'prf_0000000009',
        ...(input as object),
      }),
      '/rpc/profiles/update': (input) => ({ ...SAVED_PROFILE, ...(input as object) }),
      '/rpc/profiles/rename': (input) => ({
        ...SAVED_PROFILE,
        name: (input as { name: string }).name,
      }),
    }),
  );

describe('profiles', () => {
  it('is offered by the server, not read-only and not destructive', () => {
    const tool = TOOLS.find((one) => one.name === 'profiles');
    expect(tool?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
  });

  it('lists the model’s profiles by default', async () => {
    const { tool } = testTool(await studio());
    expect(await runProfiles({}, tool)).toMatchObject({
      exitCode: 0,
      result: {
        model: 'qwen-image-2.1',
        profiles: [{ key: 'sketch' }, { key: 'standard' }, { own: true }],
      },
    });
  });

  it('copies, sets and renames by name', async () => {
    const { tool } = testTool(await studio());

    expect(await runProfiles({ action: 'copy', name: 'Banner' }, tool)).toMatchObject({
      exitCode: 0,
    });
    expect(inputsOf('/rpc/profiles/save')).toEqual([
      { model: 'qwen-image-2.1', name: 'Banner copy', values: SAVED_PROFILE.values },
    ]);

    expect(
      await runProfiles({ action: 'set', name: 'Banner', steps: 33, cfgNegative: 2 }, tool),
    ).toMatchObject({ exitCode: 0 });
    expect(inputsOf('/rpc/profiles/update')).toEqual([
      { id: SAVED_PROFILE.id, values: { ...SAVED_PROFILE.values, steps: 33, cfgWithNegative: 2 } },
    ]);

    expect(
      await runProfiles({ action: 'rename', name: 'Banner', newName: 'Placard' }, tool),
    ).toMatchObject({ exitCode: 0 });
    expect(inputsOf('/rpc/profiles/rename')).toEqual([{ id: SAVED_PROFILE.id, name: 'Placard' }]);
  });

  it('refuses a field the action does not take, and a built-in profile', async () => {
    const { tool } = testTool(await studio());
    expect(await runProfiles({ action: 'list', steps: 3 }, tool)).toMatchObject({ exitCode: 1 });
    expect(await runProfiles({ action: 'rename', name: 'Banner' }, tool)).toMatchObject({
      exitCode: 1,
    });
    expect(await runProfiles({ action: 'set', name: 'standard', steps: 3 }, tool)).toMatchObject({
      exitCode: 1,
    });
    expect(inputsOf('/rpc/profiles/update')).toEqual([]);
  });
});
