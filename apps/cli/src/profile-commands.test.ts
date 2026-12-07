import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { PROFILE_MODEL, SAVED_PROFILE } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const OTHER = { ...SAVED_PROFILE, id: 'prf_0000000002' as const, name: 'Billboard' };

/** A studio with the model and the user's saved profiles; the writes answer the row they would make. */
const studio = (saved = [SAVED_PROFILE]) =>
  fakeStudio(
    studioRoutes({
      '/rpc/models/list': () => [PROFILE_MODEL],
      '/rpc/profiles/list': () => saved,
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

describe('onart profile list', () => {
  it('shows the built-in profiles, then the user’s own, as his menu does, for the default model', async () => {
    const url = await studio();
    const done = await gen(['profile', 'list'], { ONART_URL: url });
    expect(done.exitCode).toBe(0);
    expect(done.json).toEqual({
      model: 'qwen-image-2.1',
      profiles: [
        {
          key: 'sketch',
          name: 'Sketch',
          own: false,
          values: { steps: 20, cfg: 1, cfgWithNegative: 2.5, longSide: 768 },
        },
        {
          key: 'standard',
          name: 'Regular',
          own: false,
          values: { steps: 25, cfg: 1, cfgWithNegative: 2.5, longSide: 1024 },
        },
        { key: SAVED_PROFILE.id, name: 'Banner', own: true, values: SAVED_PROFILE.values },
      ],
    });
    expect(inputsOf('/rpc/profiles/list')).toEqual([{ model: 'qwen-image-2.1' }]);
  });

  it('refuses a model the studio does not have', async () => {
    const url = await studio();
    const done = await gen(['profile', 'list', '--model', 'nope'], { ONART_URL: url });
    expect(done.exitCode).toBe(1);
    expect(done.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});

describe('onart profile copy', () => {
  it('saves a built-in profile’s numbers and «Розмір» as «<name> copy»', async () => {
    const url = await studio();
    const done = await gen(['profile', 'copy', 'standard'], { ONART_URL: url });
    expect(done.exitCode).toBe(0);
    expect(inputsOf('/rpc/profiles/save')).toEqual([
      {
        model: 'qwen-image-2.1',
        name: 'Regular copy',
        values: { steps: 25, cfg: 1, cfgWithNegative: 2.5, longSide: 1024 },
      },
    ]);
    expect(done.json).toMatchObject({ id: 'prf_0000000009', name: 'Regular copy' });
  });

  it('copies an own profile’s stored values; a copy of a copy counts from the original', async () => {
    const copy = { ...SAVED_PROFILE, id: 'prf_0000000003' as const, name: 'Banner copy' };
    const url = await studio([SAVED_PROFILE, copy]);
    await gen(['profile', 'copy', 'banner copy'], { ONART_URL: url });
    expect(inputsOf('/rpc/profiles/save')).toEqual([
      { model: 'qwen-image-2.1', name: 'Banner copy 2', values: SAVED_PROFILE.values },
    ]);
  });

  it('refuses a profile nobody has, saving nothing', async () => {
    const url = await studio();
    const done = await gen(['profile', 'copy', 'nosuch'], { ONART_URL: url });
    expect(done.exitCode).toBe(1);
    expect(inputsOf('/rpc/profiles/save')).toEqual([]);
  });
});

describe('onart profile set', () => {
  it('lays the given values over the profile’s own and writes them all', async () => {
    const url = await studio();
    const done = await gen(
      [
        'profile',
        'set',
        'Banner',
        '--steps',
        '34',
        '--cfg-negative',
        '3.5',
        '--sampler',
        'heun',
        '--size',
        '1536',
      ],
      { ONART_URL: url },
    );
    expect(done.exitCode).toBe(0);
    expect(inputsOf('/rpc/profiles/update')).toEqual([
      {
        id: SAVED_PROFILE.id,
        values: { steps: 34, cfg: 1, cfgWithNegative: 3.5, longSide: 1536, sampler: 'heun' },
      },
    ]);
  });

  it('refuses a built-in profile (copy it first), a sampler the model lacks, and a call that sets nothing', async () => {
    const url = await studio();
    const built = await gen(['profile', 'set', 'standard', '--steps', '30'], { ONART_URL: url });
    expect(built.exitCode).toBe(1);
    expect(built.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    const sampler = await gen(['profile', 'set', 'Banner', '--sampler', 'ddim'], {
      ONART_URL: url,
    });
    expect(sampler.exitCode).toBe(1);
    const nothing = await gen(['profile', 'set', 'Banner'], { ONART_URL: url });
    expect(nothing.exitCode).toBe(1);
    const missing = await gen(['profile', 'set', 'nosuch', '--steps', '30'], { ONART_URL: url });
    expect(missing.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(inputsOf('/rpc/profiles/update')).toEqual([]);
  });
});

describe('onart profile rename', () => {
  it('renames an own profile, and refuses a built-in one', async () => {
    const url = await studio([SAVED_PROFILE, OTHER]);
    const done = await gen(['profile', 'rename', 'banner', 'Placard'], { ONART_URL: url });
    expect(done.exitCode).toBe(0);
    expect(inputsOf('/rpc/profiles/rename')).toEqual([{ id: SAVED_PROFILE.id, name: 'Placard' }]);
    expect(done.json).toMatchObject({ name: 'Placard' });

    const built = await gen(['profile', 'rename', 'standard', 'Another'], { ONART_URL: url });
    expect(built.exitCode).toBe(1);
    expect(inputsOf('/rpc/profiles/rename')).toHaveLength(1);
  });

  it('refuses a name longer than 24 characters before asking the studio', async () => {
    const url = await studio([SAVED_PROFILE]);
    const done = await gen(['profile', 'rename', 'Banner', 'z'.repeat(25)], { ONART_URL: url });
    expect(done.exitCode).toBe(1);
    expect(done.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(inputsOf('/rpc/profiles/rename')).toEqual([]);
  });

  it('shows the studio’s CONFLICT when the name is taken', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/models/list': () => [PROFILE_MODEL],
        '/rpc/profiles/list': () => [SAVED_PROFILE],
        '/rpc/profiles/rename': () => appError('CONFLICT', 409, 'name taken'),
      }),
    );
    const done = await gen(['profile', 'rename', 'Banner', 'Sketch'], { ONART_URL: url });
    expect(done.exitCode).toBe(1);
    expect(done.json).toMatchObject({ error: { code: 'CONFLICT' } });
  });
});
