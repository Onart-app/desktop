import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { promptTexts, WORKSPACE } from './testing/fixtures.ts';

import type { PromptTexts } from '@onart/contracts';

afterEach(stopFakeStudio);

const MASCOT = 'prp_abcdefghjk';

/** The least a `settings.set` and a `settings.get` answer hold. */
const SETTINGS = {
  llm: { baseUrl: 'http://127.0.0.1:8080/v1', apiKeySet: false, temperature: 0.4 },
  network: { allowedHosts: [], lan: true, port: 9240 },
  paths: {},
  devices: { textEncoder: {} },
  models: { variants: {} },
};

/** What `settings.get` adds to it: the paths and the network in force. */
const IN_FORCE = {
  pathsInForce: { engine: 'E:\\engine', gallery: 'E:\\gallery' },
  networkInForce: { lan: true, port: 9240, phoneUrls: [], pinned: false },
};

/** The texts of a profile as the studio answers them: every key shipped but `edit`, the area kinds' switches at their defaults. */
const textsOf = (profile: string) =>
  promptTexts(profile as PromptTexts['profile'], { departures: ['edit'] });

/** A studio with one profile of his, «Mascot style», used by the main workspace. */
const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/settings/set': () => SETTINGS,
      '/rpc/settings/get': () => ({
        ...SETTINGS,
        ...IN_FORCE,
        prompts: {
          profiles: { [MASCOT]: { name: 'Mascot style' } },
          assign: { [WORKSPACE.id]: MASCOT },
        },
      }),
      '/rpc/settings/prompts': (input) => {
        const asked = input as { profile?: string; workspace?: string } | undefined;
        return textsOf(asked?.profile ?? (asked?.workspace === undefined ? 'standard' : MASCOT));
      },
    }),
  );

describe('onart prompts', () => {
  it('reads the texts of a profile, of the one a workspace uses, or one mode', async () => {
    const url = await studio();

    const standard = await gen(['prompts'], { ONART_URL: url });
    const named = await gen(['prompts', 'edit', '--profile', 'mascot STYLE'], { ONART_URL: url });
    const used = await gen(['prompts', '--workspace', WORKSPACE.name.toUpperCase()], {
      ONART_URL: url,
    });

    expect(standard.json).toMatchObject({
      profile: 'standard',
      routes: { detail: true },
      prompts: { remove: { source: 'shipped' }, areaFix: { source: 'shipped' } },
    });
    expect(named.json).toMatchObject({ profile: MASCOT, mode: 'edit', source: 'departure' });
    expect(used.json).toMatchObject({ profile: MASCOT, workspace: WORKSPACE.id });
    expect(inputsOf('/rpc/settings/prompts')).toEqual([
      undefined,
      { profile: MASCOT },
      { workspace: WORKSPACE.id },
    ]);
  });

  it('sets texts and routes on the profile named, or on the one a workspace uses, and has a workspace use a profile', async () => {
    const url = await studio();

    const text = await gen(
      ['prompts', 'remove', '--profile', 'Mascot style', '--text', ' Fill. '],
      {
        ONART_URL: url,
      },
    );
    const reset = await gen(['prompts', 'edit', '--workspace', WORKSPACE.name, '--reset'], {
      ONART_URL: url,
    });
    const routes = await gen(['prompts', '--route', 'fix=on', '--route', 'detail=off'], {
      ONART_URL: url,
    });
    const use = await gen(['prompts', '--workspace', WORKSPACE.name, '--use', 'standard'], {
      ONART_URL: url,
    });

    expect([text, reset, routes, use].map((run) => run.exitCode)).toEqual([0, 0, 0, 0]);
    expect(inputsOf('/rpc/settings/set')).toEqual([
      { prompts: { profiles: { [MASCOT]: { remove: 'Fill.' } } } },
      { prompts: { profiles: { [MASCOT]: { edit: '' } } } },
      { prompts: { profiles: { standard: { routes: { edit: true, detail: false } } } } },
      { prompts: { assign: { [WORKSPACE.id]: null } } },
    ]);
  });

  it('makes, renames, copies and deletes profiles, and never touches standard', async () => {
    const url = await studio();

    const list = await gen(['prompts', 'profiles', 'list'], { ONART_URL: url });
    const made = await gen(['prompts', 'profiles', 'new', 'Banner', '--from', 'mascot style'], {
      ONART_URL: url,
    });
    const renamed = await gen(['prompts', 'profiles', 'rename', 'Mascot style', 'Mascot'], {
      ONART_URL: url,
    });
    const copied = await gen(['prompts', 'profiles', 'copy', 'Mascot style'], { ONART_URL: url });
    const deleted = await gen(['prompts', 'profiles', 'delete', MASCOT], { ONART_URL: url });
    const refused = await gen(['prompts', 'profiles', 'delete', 'standard'], { ONART_URL: url });

    expect(list.json).toMatchObject({
      profiles: [
        { id: 'standard', usedBy: [] },
        { id: MASCOT, name: 'Mascot style', usedBy: [WORKSPACE.name] },
      ],
    });
    expect([made, renamed, copied, deleted].map((run) => run.exitCode)).toEqual([0, 0, 0, 0]);
    expect(refused.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    const [create, rename, copy, remove] = inputsOf('/rpc/settings/set').map(
      (input) => Object.entries((input as { prompts: { profiles: object } }).prompts.profiles)[0],
    );
    expect(create).toEqual([expect.stringMatching(/^prp_/), { name: 'Banner', copyOf: MASCOT }]);
    expect(rename).toEqual([MASCOT, { name: 'Mascot' }]);
    expect(copy).toEqual([
      expect.stringMatching(/^prp_/),
      { name: 'Mascot style 2', copyOf: MASCOT },
    ]);
    expect(remove).toEqual([MASCOT, null]);
    expect(inputsOf('/rpc/settings/set')).toHaveLength(4);
  });

  it('refuses a bad call before any request', async () => {
    const url = await fakeStudio(studioRoutes({}));
    for (const argv of [
      ['prompts', 'nope'],
      ['prompts', '--text', 'x'],
      ['prompts', 'edit', '--text', 'x', '--reset'],
      ['prompts', 'edit', '--text', '  '],
      ['prompts', '--use', 'standard'],
      ['prompts', '--profile', 'a', '--workspace', WORKSPACE.name],
      ['prompts', '--route', 'sharpen=on'],
      ['prompts', '--route', 'fix=maybe'],
      ['prompts', 'profiles', 'rename', 'standard'],
    ]) {
      const run = await gen(argv, { ONART_URL: url });
      expect(run.json, argv.join(' ')).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    }
    expect(inputsOf('/rpc/settings/set')).toEqual([]);
  });
});
