import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS, ZOOM_CHANNEL } from './bridge.ts';
import { HANG_AFTER_MS, QUICK_FAILURE_MS, WATCH_POLL_MS } from './server-watch.ts';
import { actionUrl } from './shell-page.ts';
import { startShell } from './shell.ts';
import { words } from './speech.ts';
import { FAKE_BUILD_ID, fakeShell, healthOf } from './testing/fakes.ts';
import { settleFully as flush } from './testing/fakes-tray.ts';
import { lastPageOf } from './testing/fakes-window.ts';
import { WINDOW_MIN_WIDTH } from './least-width.ts';
import { ZOOM_STEPS, zoomFile } from './zoom.ts';

import type { FakeShell } from './testing/fakes.ts';
import type { FakeWindow } from './testing/fakes-window.ts';

const CONFIG = {
  dataDir: join('E:\\', 'scratch', 'data'),
  port: 9301,
  preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
  buildId: FAKE_BUILD_ID,
};
const ORIGIN = 'http://127.0.0.1:9301';

/** The shell started over fakes, and its one window. */
const started = async (
  fake: FakeShell = fakeShell(),
): Promise<FakeShell & { window: FakeWindow }> => {
  await startShell(fake.ports, CONFIG);
  const window = fake.windows.created[0];
  if (window === undefined) throw new Error('no window');
  return Object.assign(fake, { window });
};

describe('the first window on a small screen', () => {
  it('is no larger than the screen and keeps its least width and a height of 480', async () => {
    const fake = fakeShell();
    const area = { x: 0, y: 0, width: 1093, height: 614 };
    const ports = {
      ...fake.ports,
      screen: { displays: () => [area], primaryWorkArea: () => area },
    };
    await startShell(ports, CONFIG);
    expect(fake.windows.created[0]?.options).toMatchObject({
      width: 1093,
      height: 614,
      minWidth: WINDOW_MIN_WIDTH,
      minHeight: 480,
    });
  });

  it('keeps its minimum inside a screen smaller than that', async () => {
    const fake = fakeShell();
    const area = { x: 0, y: 0, width: 480, height: 360 };
    const ports = {
      ...fake.ports,
      screen: { displays: () => [area], primaryWorkArea: () => area },
    };
    await startShell(ports, CONFIG);
    expect(fake.windows.created[0]?.options).toMatchObject({
      width: 480,
      height: 360,
      minWidth: 480,
      minHeight: 360,
    });
  });
});

describe('a studio page that dies while the backend lives', () => {
  it('is loaded again, and the cause is logged', async () => {
    const { window, log } = await started();
    window.rendererGone('oom');
    await flush();
    expect(window.loaded).toEqual([ORIGIN, ORIGIN]);
    expect(log.lines.find((line) => line.msg === 'renderer-gone')).toMatchObject({
      level: 'error',
      fields: { reason: 'oom', repeated: false },
    });
  });

  it('shows a page of the shell on a second death within a minute, so it cannot loop, and «Спробувати знову» loads the studio', async () => {
    const { window, clock } = await started();
    window.rendererGone('oom');
    await flush();
    clock.time += QUICK_FAILURE_MS - 1;
    window.rendererGone('crashed');
    await flush();
    expect(window.loaded).toHaveLength(3);
    expect(lastPageOf(window)).toContain(words().crashPage.rendererGoneHeading);
    // That page dying too never brings the studio back by itself: only the press does.
    window.rendererGone('crashed');
    await flush();
    expect(window.loaded).toHaveLength(4);
    expect(lastPageOf(window)).toContain(words().crashPage.rendererGoneHeading);
    expect(window.navigateTo(actionUrl('retry'))).toBe(true);
    await flush();
    expect(window.loaded.at(-1)).toBe(ORIGIN);
  });

  it('is loaded again once a minute has passed since the last death', async () => {
    const { window, clock } = await started();
    window.rendererGone('oom');
    await flush();
    clock.time += QUICK_FAILURE_MS + 1;
    window.rendererGone('oom');
    await flush();
    expect(window.loaded).toEqual([ORIGIN, ORIGIN, ORIGIN]);
  });
});

describe('a window that is gone', () => {
  it('is not raised by a second launch', async () => {
    const { window, app } = await started();
    window.destroyed = true;
    const calls = window.calls.length;
    app.startSecondInstance();
    expect(window.calls).toHaveLength(calls);
  });
});

describe('the window’s zoom', () => {
  const ctrl = (code: string, shift = false) => ({ code, control: true, shift });

  it('steps with Ctrl+=, Ctrl+− and Ctrl+0, keeps those keys from the page, and ignores the rest', async () => {
    const { window } = await started();
    expect(window.zooms).toEqual([1]);
    expect(window.pressKey(ctrl('Equal'))).toBe(true);
    expect(window.pressKey(ctrl('Equal'))).toBe(true);
    expect(window.pressKey(ctrl('Minus'))).toBe(true);
    expect(window.pressKey(ctrl('Digit0'))).toBe(true);
    expect(window.zooms).toEqual([1, 1.1, 1.25, 1.1, 1]);
    expect(window.pressKey({ code: 'Equal' })).toBe(false);
    expect(window.pressKey(ctrl('KeyS'))).toBe(false);
    expect(window.zooms).toHaveLength(5);
  });

  it('is remembered under the shell’s folder and applied again in the next run and after every page load', async () => {
    const first = await started();
    first.window.pressKey(ctrl('Equal'));
    await flush();
    const file = zoomFile(CONFIG.dataDir);
    expect(file.startsWith(join(CONFIG.dataDir, 'shell'))).toBe(true);
    const text = first.files.texts.get(file);
    expect(JSON.parse(text ?? '')).toEqual({ factor: 1.1 });

    const next = fakeShell();
    next.files.texts.set(file, text ?? '');
    const again = await started(next);
    expect(again.window.zooms).toEqual([1.1]);
    again.window.finishLoad();
    expect(again.window.zooms).toEqual([1.1, 1.1]);
  });

  it('starts at 100 % when the remembered file is not a zoom', async () => {
    const fake = fakeShell();
    fake.files.texts.set(zoomFile(CONFIG.dataDir), 'not json');
    const { window } = await started(fake);
    expect(window.zooms).toEqual([1]);
  });

  it('answers the page’s calls, tells the page what a key changed, and answers a stranger that there is none', async () => {
    const { window, ipc } = await started();
    expect(await ipc.invoke(BRIDGE_CHANNELS.getZoom, `${ORIGIN}/`)).toEqual({
      available: true,
      factor: 1,
      steps: ZOOM_STEPS,
    });
    expect(await ipc.invoke(BRIDGE_CHANNELS.zoomAction, `${ORIGIN}/`, 'in')).toEqual({
      available: true,
      factor: 1.1,
      steps: ZOOM_STEPS,
    });
    expect(await ipc.invoke(BRIDGE_CHANNELS.zoomAction, `${ORIGIN}/`, 'sideways')).toEqual({
      available: true,
      factor: 1.1,
      steps: ZOOM_STEPS,
    });
    window.pressKey(ctrl('Minus'));
    expect(
      window.sent.filter((push) => push.channel === ZOOM_CHANNEL).map((push) => push.payload),
    ).toEqual([
      { available: true, factor: 1.1, steps: ZOOM_STEPS },
      { available: true, factor: 1, steps: ZOOM_STEPS },
    ]);
    expect(await ipc.invoke(BRIDGE_CHANNELS.zoomAction, 'https://example.com/', 'in')).toEqual({
      available: false,
      factor: 1,
      steps: [],
    });
    expect(window.zooms.at(-1)).toBe(1);
  });
});

describe('the window’s guard against screen capture', () => {
  const say = (ipc: FakeShell['ipc'], on: unknown, from = `${ORIGIN}/`) =>
    ipc.invoke(BRIDGE_CHANNELS.captureGuard, from, on);

  it('protects the window when the page says so and lets go when it says otherwise, answering what it did', async () => {
    const { window, ipc } = await started();
    expect(window.protections).toEqual([]);
    expect(say(ipc, true)).toBe(true);
    expect(window.protections).toEqual([true]);
    expect(say(ipc, false)).toBe(false);
    expect(window.protections).toEqual([true, false]);
  });

  it('is set again after a page load while it is on, so a reload never opens the window, and follows what the new page says', async () => {
    const { window, ipc } = await started();
    say(ipc, true);
    window.finishLoad();
    expect(window.protections).toEqual([true, true]);
    // the reloaded page shows another workspace and says so at mount
    say(ipc, false);
    window.finishLoad();
    expect(window.protections).toEqual([true, true, false]);
  });

  it('changes nothing for a frame outside the studio or a value that is not a state, and says what stands', async () => {
    const { window, ipc } = await started();
    say(ipc, true);
    expect(say(ipc, false, 'https://example.com/')).toBe(false);
    expect(say(ipc, 'off')).toBe(true);
    expect(say(ipc, undefined)).toBe(true);
    expect(window.protections).toEqual([true]);
  });

  it('is not kept for a window that is gone', async () => {
    const { window, ipc } = await started();
    window.destroyed = true;
    expect(say(ipc, true)).toBe(false);
    expect(window.protections).toEqual([]);
  });
});

describe('a studio that moves its port while it runs', () => {
  it('is followed: the page’s move to the new port loads in the window and the bridge trusts the new origin', async () => {
    const { window, ipc, record } = await started();
    // the studio rewrote its run record with the new port
    record.alive = true;
    record.port = 9302;
    const target = 'http://127.0.0.1:9302/app/#/settings/network';
    expect(window.navigateTo(target)).toBe(true);
    await flush();
    expect(window.loaded.at(-1)).toBe(target);
    expect(await ipc.invoke(BRIDGE_CHANNELS.getZoom, 'http://127.0.0.1:9302/')).toMatchObject({
      available: true,
    });
    expect(await ipc.invoke(BRIDGE_CHANNELS.getZoom, `${ORIGIN}/`)).toMatchObject({
      available: false,
    });
  });

  it('stays on the new origin when a hang ends after the page followed the move, and the abandoned port is not trusted again', async () => {
    const { window, ipc, record, health, clock } = await started();
    record.alive = true;
    record.port = 9302;
    expect(window.navigateTo('http://127.0.0.1:9302/app/')).toBe(true);
    await flush();
    // the studio goes silent while its process lives until the hang page shows, then answers again
    health.answer = undefined;
    const limit = HANG_AFTER_MS / WATCH_POLL_MS + 5;
    const pagesBefore = window.loaded.length;
    for (let poll = 0; poll < limit && window.loaded.length === pagesBefore; poll += 1) {
      clock.advance(WATCH_POLL_MS);
      await flush();
    }
    expect(window.loaded.length).toBeGreaterThan(pagesBefore);
    health.answer = healthOf();
    clock.advance(WATCH_POLL_MS);
    await flush();
    expect(window.loaded.at(-1)).toMatch(/^http:\/\/127\.0\.0\.1:9302\b/);
    expect(await ipc.invoke(BRIDGE_CHANNELS.getZoom, `${ORIGIN}/`)).toMatchObject({
      available: false,
    });
  });
});
