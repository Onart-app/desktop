import { describe, expect, it } from 'vitest';

import { HANG_AFTER_MS, QUICK_FAILURE_MS, WATCH_POLL_MS } from './server-watch.ts';
import { actionUrl } from './shell-page.ts';
import { words } from './speech.ts';
import { healthOf } from './testing/fakes.ts';
import { settle, settleFully as flush, statusOf } from './testing/fakes-tray.ts';
import { WATCH_CONFIG as CONFIG, watchWorld as world } from './testing/fakes-watch.ts';
import { installTray } from './tray.ts';

describe('the backend watch: a server that lives and does not answer', () => {
  /** The recorded process lives and `/health` stays silent; polls until the hang page shows, and returns how long it took. */
  const silentUntilHang = async (w: ReturnType<typeof world>): Promise<number> => {
    w.record.alive = true;
    w.health.answer = undefined;
    const from = w.clock.now();
    const limit = HANG_AFTER_MS / WATCH_POLL_MS + 5;
    for (let poll = 0; poll < limit && w.pages().length === 0; poll += 1) {
      w.clock.advance(WATCH_POLL_MS);
      await flush();
    }
    return w.clock.now() - from;
  };

  it('shows the hang page only after a silence longer than the launcher’s whole stop, and stops nothing', async () => {
    const w = world();
    const silent = await silentUntilHang(w);
    expect(silent).toBeGreaterThanOrEqual(HANG_AFTER_MS);
    expect(w.pages()).toHaveLength(1);
    expect(w.lastPage()).toContain(actionUrl('restart-backend'));
    expect(w.lastPage()).toContain(actionUrl('log'));
    expect(w.lastPage()).not.toContain(actionUrl('retry'));
    expect(w.launcher.runs).toEqual([]);
    expect(w.window.calls).toContain('show');
    expect(w.log.messages()).toContain('backend-hung');
  });

  it('«Перезапустити бекенд» stops the hung backend and starts it again', async () => {
    const w = world();
    await silentUntilHang(w);
    w.launcher.onRun = () => {
      // `down` ends the process, `up` brings the server back
      const last = w.launcher.runs.at(-1)?.command;
      w.health.answer = last === 'up' ? healthOf() : undefined;
      w.record.alive = last !== 'down';
    };
    expect(w.press('restart-backend')).toBe(true);
    await flush();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down', 'up']);
    expect(w.recovered).toEqual([CONFIG.port]);
  });

  it('asks before it stops a backend that has work, and backing out stops nothing', async () => {
    const w = world();
    await silentUntilHang(w);
    w.api.statusAnswer = statusOf({ running: 'job_a' });
    w.press('restart-backend');
    await flush();
    expect(w.lastPage()).toContain(words().busyWarning.confirm.restart);
    expect(w.lastPage()).toContain(words().busyWarning.cancel);
    w.press('no');
    await flush();
    // the hang page is back, with its buttons, and no process was touched
    expect(w.lastPage()).toContain(actionUrl('restart-backend'));
    expect(w.launcher.runs).toEqual([]);
    expect(w.recovered).toEqual([]);
  });

  it('brings the studio back by itself when the backend answers again, and runs nothing', async () => {
    const w = world();
    await silentUntilHang(w);
    w.clock.advance(WATCH_POLL_MS);
    await flush();
    expect(w.recovered).toEqual([]);
    w.health.answer = healthOf();
    w.clock.advance(WATCH_POLL_MS);
    await flush();
    expect(w.recovered).toEqual([CONFIG.port]);
    expect(w.launcher.runs).toEqual([]);
    // a watch that is whole again: a later death is answered as before
    w.upWorks();
    w.clock.advance(QUICK_FAILURE_MS + 1);
    await flush();
    w.record.alive = false;
    await w.crash();
    expect(w.ups()).toBe(1);
  });

  it('does not show the hang page while a stop on purpose is under way', async () => {
    const w = world();
    w.watch.pause();
    const silent = await silentUntilHang(w);
    expect(silent).toBeGreaterThanOrEqual(HANG_AFTER_MS);
    expect(w.pages()).toEqual([]);
  });
});

describe('the tray and the watch', () => {
  const trayWorld = () => {
    const w = world();
    installTray({
      ports: w.ports,
      config: CONFIG,
      watch: w.watch,
      currentPort: () => CONFIG.port,
      onPortChange: () => undefined,
      openStudio: () => undefined,
      quit: w.quit,
      owner: w.owner,
      confirm: w.confirm,
    });
    const choose = async (id: 'stop-backend' | 'restart-backend'): Promise<void> => {
      w.tray.rightClick();
      await settle();
      w.tray.pick(id);
      await flush();
    };
    return { ...w, choose };
  };

  it('a stop from the tray is not answered with a start', async () => {
    const w = trayWorld();
    await w.choose('stop-backend');
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down']);
    await w.crash();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down']);
  });

  it('a restart from the tray resumes the watch once the server is back', async () => {
    const w = trayWorld();
    w.launcher.onRun = () => {
      // `down` stops the server, `up` brings it back
      const last = w.launcher.runs.at(-1)?.command;
      w.health.answer = last === 'up' ? healthOf() : undefined;
    };
    await w.choose('restart-backend');
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down', 'up']);
    w.clock.advance(QUICK_FAILURE_MS + 1);
    await flush();
    await w.crash();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down', 'up', 'up']);
  });

  describe('after a stop that did not end the server', () => {
    /** The tray's stop fails (`down` exits 1): the watch looks at the server again and the window says the stop did not finish. */
    const afterFailedStop = async () => {
      const w = trayWorld();
      w.launcher.answer = { exitCode: 1, stdout: '', stderr: 'no', timedOut: false };
      await w.choose('stop-backend');
      expect(w.launcher.runs.map((run) => run.command)).toEqual(['down']);
      return w;
    };

    it('a death within the next minute goes straight to the crash page, with no retry', async () => {
      const w = await afterFailedStop();
      await w.crash();
      expect(w.launcher.runs.map((run) => run.command)).toEqual(['down']);
      expect(w.lastPage()).toContain(actionUrl('retry'));
      expect(w.log.messages()).toContain('backend-down');
    });

    it('a death after that minute is retried as any other', async () => {
      const w = await afterFailedStop();
      w.launcher.answer = { exitCode: 0, stdout: '', stderr: '', timedOut: false };
      w.upWorks();
      w.clock.advance(QUICK_FAILURE_MS + 1);
      await flush();
      await w.crash();
      expect(w.launcher.runs.map((run) => run.command)).toEqual(['down', 'up']);
      expect(w.recovered).toEqual([CONFIG.port]);
    });
  });
});
