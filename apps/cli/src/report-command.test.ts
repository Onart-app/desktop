import { describe, expect, it } from 'vitest';

import { gen, REFUSING_URL } from './testing/fake-studio.ts';

import type { LauncherRun, RunLauncher } from './launcher-process.ts';

/** A launcher that records its runs and answers `run`. */
const fakeLauncher = (run: LauncherRun) => {
  const calls: (readonly string[])[] = [];
  const launcher: RunLauncher = (args) => {
    calls.push(args);
    return Promise.resolve(run);
  };
  return { calls, launcher };
};

describe('onart report', () => {
  it('runs the launcher’s report over the folders named, with no studio to call, and passes its path and list on', async () => {
    const result = {
      file: { win: 'E:\\out\\Onart-report-2026-12-08-1432.zip', wsl: '/mnt/e/out/x.zip' },
      bytes: 4096,
      logs: [
        {
          family: 'studio',
          part: 'studio',
          files: ['studio.log'],
          bytes: 10,
          kept: 10,
          cut: false,
        },
      ],
    };
    const { calls, launcher } = fakeLauncher({
      exitCode: 0,
      stdout: `${JSON.stringify(result)}\n`,
      stderr: 'Onart support report written\n',
    });
    const { exitCode, json } = await gen(
      ['report', '--out', 'E:\\out', '--data-dir', 'E:\\data'],
      { ONART_URL: REFUSING_URL },
      launcher,
    );
    expect(calls).toEqual([['report', '--out', 'E:\\out', '--data-dir', 'E:\\data']]);
    expect(exitCode).toBe(0);
    expect(json).toEqual(result);
  });

  it('refuses before any run when ONART_URL names a studio whose data folder is not given', async () => {
    const { calls, launcher } = fakeLauncher({ exitCode: 0, stdout: '{}\n', stderr: '' });
    const refused = await gen(['report'], { ONART_URL: REFUSING_URL }, launcher);
    expect(calls).toEqual([]);
    expect(refused).toMatchObject({ exitCode: 1, json: { error: { code: 'INVALID_INPUT' } } });
  });
});
