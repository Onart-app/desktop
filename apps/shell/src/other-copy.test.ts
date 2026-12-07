import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { setDevCopy } from './app-identity.ts';
import { otherCopyName } from './other-copy.ts';
import { actionUrl } from './shell-page.ts';
import { startShell } from './shell.ts';
import { words } from './speech.ts';
import { FAKE_BUILD_ID, failedStdout, fakeShell, healthOf } from './testing/fakes.ts';
import { settleFully as flush } from './testing/fakes-tray.ts';
import { lastPageOf as pageOf } from './testing/fakes-window.ts';

const CONFIG = {
  dataDir: join('E:\\', 'scratch', 'data'),
  port: 9301,
  preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
  buildId: FAKE_BUILD_ID,
};
const RUNNING = `${JSON.stringify({ state: 'running', action: 'started', pid: 1 })}\n`;

/** The other copy's studio answers `/health` with a key that is not this shell's: the launcher refuses to join it. */
const otherCopyRuns = () => {
  const fake = fakeShell();
  fake.health.answer = { ...healthOf(), dataKey: 'a1b2c3d4e5f6' };
  fake.launcher.answer = {
    exitCode: 1,
    stdout: failedStdout('CONFLICT', 'another copy', { reason: 'other-copy', port: 9301 }),
    stderr: '',
    timedOut: false,
  };
  return fake;
};

describe('two copies of Onart on one PC: the notice page', () => {
  it('offers the one button that closes the other copy, and nothing starts while it runs', async () => {
    const { ports, windows, launcher } = otherCopyRuns();
    const started = startShell(ports, CONFIG);
    await flush();
    const page = pageOf(windows.created[0]);
    expect(page).toContain(words().noticePage.otherCopyHeading(otherCopyName()));
    expect(page).toContain(actionUrl('close-other'));
    expect(page).not.toContain(actionUrl('restart-backend'));
    expect(launcher.runs.map((run) => run.command)).toEqual(['up']);
    windows.created[0]?.navigateTo(actionUrl('quit'));
    expect(await started).toBe('failed');
  });

  it('asks the other studio to stop, and once the port is free this copy starts in the same window', async () => {
    const fake = otherCopyRuns();
    const { ports, windows, launcher, health, api } = fake;
    const started = startShell(ports, CONFIG);
    await flush();
    const ask = api.makeWay.bind(api);
    api.makeWay = () => {
      // the other studio stops: its port frees, and the next `up` finds nothing and starts this copy
      health.answer = undefined;
      launcher.answer = { exitCode: 0, stdout: RUNNING, stderr: '', timedOut: false };
      launcher.onRun = () => {
        health.answer = healthOf();
      };
      return ask();
    };
    windows.created[0]?.navigateTo(actionUrl('close-other'));
    expect(await started).toBe('started');
    expect(api.makeWayCalls).toBe(1);
    expect(windows.created).toHaveLength(1);
  });

  it('never forces: a studio that works refuses, and the page says what it is busy with and keeps the button', async () => {
    const { ports, windows, health, api } = otherCopyRuns();
    const started = startShell(ports, CONFIG);
    await flush();
    api.makeWayAnswer = { ok: false, refusal: { kind: 'busy', holds: ['job', 'download'] } };
    windows.created[0]?.navigateTo(actionUrl('close-other'));
    await flush();
    const page = pageOf(windows.created[0]);
    expect(page).toContain(words().noticePage.otherCopyHolds.job);
    expect(page).toContain(words().noticePage.otherCopyHolds.download);
    expect(page).toContain(actionUrl('close-other'));
    expect(health.answer).toBeDefined();
    windows.created[0]?.navigateTo(actionUrl('quit'));
    await started;
  });

  it('names the other copy: the dev copy is the one that is not the installed app', () => {
    setDevCopy(true);
    const fromDev = otherCopyName();
    setDevCopy(false);
    expect(otherCopyName()).not.toBe(fromDev);
  });
});
