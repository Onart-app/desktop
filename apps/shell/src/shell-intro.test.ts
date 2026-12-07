import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS } from './bridge.ts';
import { pageDataUrl } from './shell-page.ts';
import { startShell } from './shell.ts';
import { START_INTRO_HOLD_MS, startPage } from './start-page.ts';
import { FAKE_BUILD_ID, fakeShell, healthOf } from './testing/fakes.ts';
import { settle } from './testing/fakes-tray.ts';

const CONFIG = {
  dataDir: join('E:\\', 'scratch', 'data'),
  port: 9301,
  preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
  buildId: FAKE_BUILD_ID,
};
const ORIGIN = 'http://127.0.0.1:9301';
/** The calls a page waits on: they have a handler from the start, before any window. */
const SYNC_CHANNELS = [BRIDGE_CHANNELS.captureGuard, BRIDGE_CHANNELS.lookSync].sort();

describe('startShell: the intro on the start page', () => {
  /** A studio that is down: the launcher brings it up, after `delay` ms of the shell's clock. */
  const slowStart = (delay: number) => {
    const fake = fakeShell();
    fake.health.answer = undefined;
    fake.launcher.onRun = () => {
      // the page has finished loading by the time the launcher's time passes
      fake.launcher.hold = settle().then(() => {
        fake.clock.advance(delay);
      });
      fake.health.answer = healthOf();
    };
    return fake;
  };

  it('holds the window on the start page for the whole intro when the backend answers at once, then loads the studio', async () => {
    const fake = slowStart(0);
    const begin = fake.clock.now();
    expect(await startShell(fake.ports, CONFIG)).toBe('started');
    expect(fake.clock.now() - begin).toBe(START_INTRO_HOLD_MS);
    const loaded = fake.windows.created[0]?.loaded ?? [];
    expect(loaded).toHaveLength(2);
    expect(loaded[1]).toBe(`${ORIGIN}/app/?intro=played`);
  });

  it('waits only for what is left of the intro when the backend took part of it', async () => {
    const fake = slowStart(1000);
    const begin = fake.clock.now();
    await startShell(fake.ports, CONFIG);
    expect(fake.clock.now() - begin).toBe(START_INTRO_HOLD_MS);
  });

  it('does not wait when the backend was slower than the intro: the studio loads as it answers', async () => {
    const fake = slowStart(START_INTRO_HOLD_MS + 4000);
    const begin = fake.clock.now();
    await startShell(fake.ports, CONFIG);
    expect(fake.clock.now() - begin).toBe(START_INTRO_HOLD_MS + 4000);
    expect(fake.windows.created[0]?.loaded[1]).toBe(`${ORIGIN}/app/?intro=played`);
  });

  it('has no hold under reduced motion, and still hands the window to the studio with intro=played', async () => {
    const fake = slowStart(0);
    fake.theme.reducedMotion = true;
    const begin = fake.clock.now();
    await startShell(fake.ports, CONFIG);
    expect(fake.clock.now() - begin).toBe(0);
    expect(fake.windows.created[0]?.loaded[1]).toBe(`${ORIGIN}/app/?intro=played`);
  });

  it('never reloads the start page for a status change: one window, one data: page, one studio load', async () => {
    const fake = slowStart(0);
    await startShell(fake.ports, CONFIG);
    expect(fake.windows.created).toHaveLength(1);
    expect(fake.windows.created[0]?.calls.filter((call) => call === 'loadURL')).toHaveLength(2);
  });

  it('does not show the start page, and keeps the SPA’s own intro (no intro=played), when the studio already runs', async () => {
    const { ports, clock, windows } = fakeShell();
    const begin = clock.now();
    await startShell(ports, CONFIG);
    expect(clock.now() - begin).toBe(0);
    expect(windows.created[0]?.loaded).toEqual([ORIGIN]);
  });

  it('quits when the user closes the window during the hold, and never loads the studio', async () => {
    const fake = slowStart(0);
    fake.clock.sleep = () => {
      fake.windows.created[0]?.userClose();
      return Promise.resolve();
    };
    expect(await startShell(fake.ports, CONFIG)).toBe('failed');
    expect(fake.app.quitCalls).toBe(1);
    expect(fake.windows.created[0]?.loaded).toHaveLength(1);
    expect(fake.ipc.channels()).toEqual(SYNC_CHANNELS);
  });

  it('answers every synchronous call of a page before the first window exists, and nothing to a page off the studio', async () => {
    const fake = slowStart(0);
    let known: string[] | undefined;
    const ports = {
      ...fake.ports,
      windows: {
        ...fake.windows,
        create: (options: Parameters<typeof fake.windows.create>[0]) => {
          known ??= fake.ipc.channels();
          return fake.windows.create(options);
        },
      },
    };
    await startShell(ports, CONFIG);
    expect(known).toEqual(SYNC_CHANNELS);
    expect(fake.ipc.invoke(BRIDGE_CHANNELS.lookSync, ORIGIN)).not.toBeNull();
    expect(fake.ipc.invoke(BRIDGE_CHANNELS.lookSync, pageDataUrl(startPage()))).toBeNull();
    expect(fake.ipc.invoke(BRIDGE_CHANNELS.captureGuard, pageDataUrl(startPage()), true)).toBe(
      false,
    );
  });

  it('hides the window to the tray, as before, once the studio has loaded', async () => {
    const fake = slowStart(0);
    await startShell(fake.ports, CONFIG);
    const window = fake.windows.created[0];
    expect(window?.userClose()).toBe(true);
    expect(window?.hidden).toBe(true);
    expect(fake.app.quitCalls).toBe(0);
  });

  it('guards the start window like the studio’s: an outside navigation is cancelled', async () => {
    const fake = slowStart(0);
    fake.launcher.onRun = () => {
      expect(fake.windows.created[0]?.navigateTo('https://example.com/')).toBe(true);
      fake.health.answer = healthOf();
    };
    await startShell(fake.ports, CONFIG);
  });

  it('survives a start page that fails to load: the studio still loads', async () => {
    const fake = slowStart(0);
    fake.windows.failLoads.push(pageDataUrl(startPage()));
    expect(await startShell(fake.ports, CONFIG)).toBe('started');
    expect(fake.windows.created[0]?.loaded[1]).toBe(`${ORIGIN}/app/?intro=played`);
  });
});
