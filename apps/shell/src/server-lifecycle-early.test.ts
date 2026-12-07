import { join } from 'node:path';

import { dataKeyOfPath } from '@onart/contracts/light';
import { describe, expect, it } from 'vitest';

import { ensureStudio } from './server-lifecycle.ts';
import { FAKE_BUILD_ID, fakeShell, healthOf } from './testing/fakes.ts';

const DATA_DIR = join('E:\\', 'scratch', 'data');
const CONFIG = { dataDir: DATA_DIR, port: 9301, explicitPort: true, buildId: FAKE_BUILD_ID };

describe('ensureStudio: the launcher is not waited out for the folder’s own studio', () => {
  /** A start whose launcher is still working (its `up` ends only on `release`); the studio that comes up reports `dataKey`. */
  const working = (dataKey: string | undefined) => {
    const shell = fakeShell();
    shell.health.answer = undefined;
    let release = (): void => undefined;
    shell.launcher.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    // a port the launcher reports that the early path never knew: it tells which way the start went
    shell.launcher.answer = {
      exitCode: 0,
      stdout: `${JSON.stringify({ state: 'running', action: 'started', pid: 4242, port: 9302 })}\n`,
      stderr: '',
      timedOut: false,
    };
    shell.launcher.onRun = () => {
      shell.health.answer = { ...healthOf(), dataKey };
      // the clock turns once the start has begun to poll: the studio is asked for while the launcher still works
      queueMicrotask(() => {
        shell.clock.advance(1000);
      });
    };
    return { shell, release };
  };

  it('goes on at the first /health that reports the folder’s own data key, while the launcher still runs', async () => {
    const { shell, release } = working(dataKeyOfPath(DATA_DIR));
    const start = await ensureStudio(shell.ports, CONFIG, () => undefined);
    expect(start).toEqual({ kind: 'ready', attached: false, port: 9301 });
    release();
  });

  it('never takes another copy’s studio or one that reports no key: it waits for the launcher’s own verdict', async () => {
    for (const key of [dataKeyOfPath('E:\\elsewhere'), undefined]) {
      const { shell, release } = working(key);
      const answer = shell.health.check.bind(shell.health);
      let asked = 0;
      shell.health.check = () => {
        // the first look is the start's own; the second is the poll's, which refuses this studio: now the launcher ends
        asked += 1;
        if (asked === 2) queueMicrotask(release);
        return answer();
      };
      const start = await ensureStudio(shell.ports, CONFIG, () => undefined);
      expect(start).toEqual({ kind: 'ready', attached: false, port: 9302 });
    }
  });
});
