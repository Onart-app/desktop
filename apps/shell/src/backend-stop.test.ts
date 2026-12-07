import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { stopBackend } from './backend-stop.ts';
import { DOWN_TIMEOUT_MS } from './quit.ts';
import { leadDownArgs } from './server-lifecycle.ts';
import { FAKE_BUILD_ID, fakeShell } from './testing/fakes.ts';

const CONFIG = { dataDir: join('E:\\', 'scratch', 'data'), port: 9301, buildId: FAKE_BUILD_ID };

const setup = (answer: boolean) => {
  const fake = fakeShell();
  const order: string[] = [];
  fake.launcher.onRun = () => order.push('down');
  const deps = {
    launcher: fake.launcher,
    config: CONFIG,
    confirm: () => {
      order.push('confirm');
      return Promise.resolve(answer);
    },
    beforeDown: () => order.push('before'),
  };
  return { ...fake, deps, order };
};

describe('stopBackend', () => {
  it('asks, then tells the caller it is about to stop, then runs `down` for the user', async () => {
    const { deps, order, launcher } = setup(true);
    expect(await stopBackend(deps, 'stop')).toBe('stopped');
    expect(order).toEqual(['confirm', 'before', 'down']);
    expect(launcher.runs).toEqual([
      { command: 'down', args: leadDownArgs(CONFIG), timeoutMs: DOWN_TIMEOUT_MS },
    ]);
  });

  it('stops nothing when the user backs out', async () => {
    const { deps, order, launcher } = setup(false);
    expect(await stopBackend(deps, 'restart')).toBe('declined');
    expect(order).toEqual(['confirm']);
    expect(launcher.runs).toEqual([]);
  });

  it('says the backend may still run when `down` fails or times out', async () => {
    for (const answer of [
      { exitCode: 1, stdout: '', stderr: 'no', timedOut: false },
      { exitCode: null, stdout: '', stderr: '', timedOut: true },
    ]) {
      const { deps, launcher } = setup(true);
      launcher.answer = answer;
      expect(await stopBackend(deps, 'stop')).toBe('failed');
    }
  });
});
