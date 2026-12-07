import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { PROJECT } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

describe('onart project relocate', () => {
  const relocated = {
    project: { ...PROJECT, outputRoot: { win: 'E:\\Fern\\demo', wsl: '/mnt/e/Fern/demo' } },
    frames: 4,
    found: 3,
    sidecars: 2,
    failedSidecars: [],
  };

  it('points the project at the folder, translating a WSL path, and answers the counts', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/projects/relocate': () => relocated,
      }),
    );
    const { exitCode, json, stderr } = await gen(
      ['project', 'relocate', 'demo', '/mnt/e/Fern/demo'],
      {
        ONART_URL: url,
      },
    );
    expect(exitCode).toBe(0);
    expect(json).toEqual(relocated);
    expect(stderr).toMatch(/3 of 4 frames found/);
    expect(inputsOf('/rpc/projects/relocate')).toEqual([
      { id: PROJECT.id, outputRoot: 'E:\\Fern\\demo' },
    ]);
  });

  it('refuses an unknown project or a bad folder before relocating, and passes the studio refusal on', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/projects/relocate': () =>
          appError('INVALID_INPUT', 400, 'None of the 4 frames is there'),
      }),
    );
    for (const argv of [
      ['project', 'relocate', 'nope', 'E:\\Fern'],
      ['project', 'relocate', 'demo', '\\\\server\\share\\x'],
    ]) {
      expect((await gen(argv, { ONART_URL: url })).exitCode, argv.join(' ')).toBe(1);
    }
    expect(inputsOf('/rpc/projects/relocate')).toEqual([]);

    const refused = await gen(['project', 'relocate', 'demo', 'E:\\Empty'], { ONART_URL: url });
    expect(refused.exitCode).toBe(1);
    expect(refused.json).toMatchObject({ error: { message: 'None of the 4 frames is there' } });
  });
});
