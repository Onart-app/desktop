import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const FILE = {
  win: 'D:\\Move\\Onart-gallery-2026-12-07.zip',
  wsl: '/mnt/d/Move/Onart-gallery-2026-12-07.zip',
};
const running = { state: 'running', act: 'export', file: FILE, bytes: 100, bytesDone: 40 };
const done = {
  state: 'done',
  act: 'export',
  file: FILE,
  bytes: 100,
  frames: 3,
  workspaces: 1,
  skipped: 1,
};

describe('onart transfer', () => {
  it('writes the keys only on the user’s word, replaces the settings only on it, and follows a gallery export to its end', async () => {
    let looks = 0;
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/transfer/exportSettings': () => ({ file: FILE, bytes: 2048 }),
        '/rpc/transfer/importSettings': () => ({ changes: ['previews'], libraries: [] }),
        '/rpc/transfer/exportGallery': () => running,
        '/rpc/transfer/status': () => {
          looks += 1;
          return looks < 2 ? running : done;
        },
      }),
    );
    const env = { ONART_URL: url };

    const unsaid = await gen(['transfer', 'export', 'settings', '--secrets'], env);
    expect(unsaid.exitCode).not.toBe(0);
    const unsaidImport = await gen(
      ['transfer', 'import', 'settings', 'D:\\Move\\Onart-settings.zip'],
      env,
    );
    expect(unsaidImport.exitCode).not.toBe(0);
    expect(inputsOf('/rpc/transfer/exportSettings')).toEqual([]);
    expect(inputsOf('/rpc/transfer/importSettings')).toEqual([]);

    const plain = await gen(['transfer', 'export', 'settings', '--folder', 'D:\\Move'], env);
    expect(plain.exitCode).toBe(0);
    expect(inputsOf('/rpc/transfer/exportSettings')).toEqual([
      { secrets: false, folder: 'D:\\Move' },
    ]);

    const replaced = await gen(
      ['transfer', 'import', 'settings', 'D:\\Move\\Onart-settings.zip', '--yes'],
      env,
    );
    expect(replaced.exitCode).toBe(0);
    expect(inputsOf('/rpc/transfer/importSettings')).toEqual([
      { file: 'D:\\Move\\Onart-settings.zip' },
    ]);

    const exported = await gen(
      ['transfer', 'export', 'gallery', '--workspace', 'wsp_0000000000'],
      env,
    );
    expect(exported.exitCode).toBe(0);
    expect(exported.json).toMatchObject({ frames: 3, skipped: 1, file: FILE.win });
    expect(inputsOf('/rpc/transfer/exportGallery')).toEqual([{ workspaces: ['wsp_0000000000'] }]);
    expect(looks).toBeGreaterThan(0);
  });

  it('reports a gallery import that failed with the studio’s cause as its exit', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/transfer/importGallery': () => ({
          state: 'failed',
          act: 'import',
          file: FILE,
          reason: 'The gallery’s drive has 10 bytes free',
          cause: 'room',
        }),
      }),
    );
    const failed = await gen(['transfer', 'import', 'gallery', FILE.win], { ONART_URL: url });
    expect(failed.exitCode).not.toBe(0);
    expect(failed.json).toMatchObject({ error: { code: 'CONFLICT', details: { cause: 'room' } } });
  });
});
