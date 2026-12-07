import { describe, expect, it } from 'vitest';

import { createPortFollow } from './live-port.ts';
import { serverConsoleLog } from './server-lifecycle.ts';
import { QUICK_FAILURE_MS, RETRY_PAUSES_MS, WATCH_POLL_MS } from './server-watch.ts';
import { actionUrl } from './shell-page.ts';
import { words } from './speech.ts';
import { failedStdout, healthOf } from './testing/fakes.ts';
import { settleFully as flush } from './testing/fakes-tray.ts';
import { WATCH_CONFIG as CONFIG, watchWorld as world } from './testing/fakes-watch.ts';

const LOG_TAIL = 'listening\nError: EMFILE: too many open files\n    at FileHandle.open';
const PORT_HELD = failedStdout('CONFLICT', 'held', {
  reason: 'port-held',
  port: 9301,
  pid: 900,
  exePath: 'C:\\Other\\app.exe',
});
const RUNNING = `${JSON.stringify({ state: 'running', action: 'started', pid: 1 })}\n`;

describe('the backend watch: a server that dies', () => {
  it('leaves a healthy server alone', async () => {
    const w = world();
    for (let poll = 0; poll < 5; poll += 1) {
      w.clock.advance(WATCH_POLL_MS);
      await flush();
    }
    expect(w.health.checks).toBe(5);
    expect(w.launcher.runs).toEqual([]);
    expect(w.pages()).toEqual([]);
  });

  it('does not act on one missed poll', async () => {
    const w = world();
    w.health.answer = undefined;
    w.clock.advance(WATCH_POLL_MS);
    await flush();
    w.health.answer = healthOf();
    w.clock.advance(WATCH_POLL_MS);
    await flush();
    w.health.answer = undefined;
    w.clock.advance(WATCH_POLL_MS);
    await flush();
    expect(w.launcher.runs).toEqual([]);
  });

  it('starts the server again after the first pause and tells the caller the port', async () => {
    const w = world();
    w.upWorks();
    await w.crash();
    expect(w.sleeps).toEqual([RETRY_PAUSES_MS[0]]);
    expect(w.ups()).toBe(1);
    expect(w.launcher.runs[0]?.args).toContain(CONFIG.dataDir);
    expect(w.recovered).toEqual([CONFIG.port]);
    // the window showed the start page while it waited, never a blank
    expect(w.pages()).toHaveLength(1);
    expect(w.pages()[0]).toMatch(/^data:text\/html/);
  });

  it('retries three times with growing pauses, then shows the reason from the log and the button', async () => {
    const w = world();
    w.launcher.answer = {
      exitCode: 1,
      stdout: failedStdout('FAILED', 'no'),
      stderr: '',
      timedOut: false,
    };
    w.logs.text = LOG_TAIL;
    await w.crash();
    expect(w.sleeps).toEqual([2000, 5000, 15_000]);
    expect(w.ups()).toBe(3);
    expect(w.recovered).toEqual([]);
    expect(w.logs.read).toContain(serverConsoleLog(CONFIG.dataDir));
    const last = w.lastPage();
    expect(last).toContain('EMFILE');
    expect(last).toContain(words().shellPage.buttons.retry);
    expect(last).toContain(actionUrl('retry'));
    expect(w.window.calls).toContain('show');
    expect(w.log.messages().includes('backend-down')).toBe(true);
  });

  it('retries from the button once, and the window cancels the navigation', async () => {
    const w = world();
    w.launcher.answer = {
      exitCode: 1,
      stdout: failedStdout('FAILED', 'no'),
      stderr: '',
      timedOut: false,
    };
    await w.crash();
    const before = w.ups();
    expect(w.press('retry')).toBe(true);
    await flush();
    expect(w.ups()).toBe(before + 1);
    // still down: the page is shown again, not an empty window
    expect(w.lastPage()).toContain(actionUrl('retry'));
    w.upWorks();
    w.launcher.answer = { exitCode: 0, stdout: RUNNING, stderr: '', timedOut: false };
    w.press('retry');
    await flush();
    expect(w.recovered).toEqual([CONFIG.port]);
  });

  it('ignores a button when no page of the watch is shown', async () => {
    const w = world();
    w.press('retry');
    w.press('restart-backend');
    await flush();
    expect(w.launcher.runs).toEqual([]);
  });

  it('shows the page at once when the server dies again within a minute of a restart', async () => {
    const w = world();
    w.upWorks();
    await w.crash();
    expect(w.recovered).toHaveLength(1);
    const upsBefore = w.ups();
    w.launcher.onRun = undefined;
    await w.crash();
    expect(w.ups()).toBe(upsBefore);
    expect(w.lastPage()).toContain(actionUrl('retry'));
  });

  it('a start problem that waiting cannot change ends the retries and shows its own page, with a retry that works', async () => {
    const w = world();
    w.launcher.answer = { exitCode: 1, stdout: PORT_HELD, stderr: '', timedOut: false };
    await w.crash();
    // one start, not three: another pause would meet the same program
    expect(w.sleeps).toEqual([RETRY_PAUSES_MS[0]]);
    expect(w.ups()).toBe(1);
    expect(w.lastPage()).toContain('app.exe');
    expect(w.lastPage()).toContain(actionUrl('retry'));
    expect(w.lastPage()).not.toContain('EMFILE');
    expect(w.log.messages()).toContain('backend-down');

    // the program is closed: the same button brings the studio back
    w.upWorks();
    w.launcher.answer = { exitCode: 0, stdout: RUNNING, stderr: '', timedOut: false };
    w.press('retry');
    await flush();
    expect(w.recovered).toEqual([CONFIG.port]);
  });

  it('a server of another build comes up: the page offers the restart of the backend, not another start', async () => {
    const w = world();
    w.launcher.onRun = () => {
      w.health.answer = healthOf('0.0.0+older');
    };
    await w.crash();
    expect(w.sleeps).toEqual([RETRY_PAUSES_MS[0]]);
    expect(w.lastPage()).toContain(actionUrl('restart-backend'));
    expect(w.lastPage()).not.toContain(actionUrl('retry'));
  });

  it('retries a death that comes long after the last restart', async () => {
    const w = world();
    w.upWorks();
    await w.crash();
    w.clock.advance(QUICK_FAILURE_MS + 1);
    await flush();
    await w.crash();
    expect(w.ups()).toBe(2);
    expect(w.recovered).toHaveLength(2);
  });

  it('does not restart a stop on purpose that left no record (onart down)', async () => {
    const w = world();
    w.record.exists = false;
    await w.crash();
    expect(w.launcher.runs).toEqual([]);
    expect(w.pages()).toEqual([]);
  });

  it('does not take an orderly stop that is still under way for a crash, and keeps polling', async () => {
    const w = world();
    // `onart down`: the listener closed at once, the process lives on while ComfyUI unloads, the record is removed only at its end
    w.record.alive = true;
    await w.crash();
    expect(w.launcher.runs).toEqual([]);
    expect(w.pages()).toEqual([]);
    // still under way ten seconds later: still nothing, and a poll asks again at once (not after two more misses)
    const asked = w.health.checks;
    w.clock.advance(WATCH_POLL_MS);
    await flush();
    expect(w.health.checks).toBe(asked + 1);
    expect(w.launcher.runs).toEqual([]);
    // the stop ends: the process is gone and the record with it
    w.record.alive = false;
    w.record.exists = false;
    w.clock.advance(WATCH_POLL_MS);
    await flush();
    w.clock.advance(WATCH_POLL_MS);
    await flush();
    expect(w.launcher.runs).toEqual([]);
    expect(w.pages()).toEqual([]);
  });

  it('starts the server when the recorded process turns out to be dead after all', async () => {
    const w = world();
    w.upWorks();
    w.record.alive = true;
    await w.crash();
    expect(w.ups()).toBe(0);
    w.record.alive = false;
    w.clock.advance(WATCH_POLL_MS);
    await flush();
    expect(w.ups()).toBe(1);
    expect(w.recovered).toEqual([CONFIG.port]);
  });

  it('does not restart while paused, and watches again after resume', async () => {
    const w = world();
    w.watch.pause();
    await w.crash();
    expect(w.launcher.runs).toEqual([]);
    w.health.answer = healthOf();
    w.watch.resume(CONFIG.port);
    w.upWorks();
    w.clock.advance(QUICK_FAILURE_MS + 1);
    await flush();
    await w.crash();
    expect(w.ups()).toBe(1);
  });

  it('does not restart once the shell is quitting', async () => {
    const w = world();
    await w.quit.request();
    const downs = w.launcher.runs.length;
    await w.crash();
    expect(w.launcher.runs).toHaveLength(downs);
    expect(w.launcher.runs.every((run) => run.command === 'down')).toBe(true);
  });

  it('a quit during a restart’s `up` waits for it, then stops the server that came back', async () => {
    const w = world();
    let release = (): void => undefined;
    w.launcher.onRun = () => {
      if (w.launcher.runs.at(-1)?.command !== 'up') return;
      w.health.answer = healthOf();
      w.launcher.hold = new Promise<void>((resolve) => {
        release = resolve;
      });
    };
    await w.crash();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['up']);
    // the user quits while `up` is starting the new server: nothing has been recorded yet
    const quitting = w.quit.request();
    await flush();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['up']);
    expect(w.app.exits).toEqual([]);
    release();
    await quitting;
    await flush();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['up', 'down']);
    expect(w.app.exits).toEqual([0]);
    // the window is not sent back to a server that is being stopped
    expect(w.recovered).toEqual([]);
  });

  it('a quit during the pause before a retry waits for the recovery and starts nothing', async () => {
    const w = world();
    const clock = w.clock;
    const sleep = clock.sleep.bind(clock);
    let quitting: Promise<void> | undefined;
    clock.sleep = async (ms) => {
      quitting = w.quit.request();
      await flush();
      await sleep(ms);
    };
    await w.crash();
    await quitting;
    expect(w.ups()).toBe(0);
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down']);
    expect(w.app.exits).toEqual([0]);
  });

  it('gives up quietly when a stop begins during the pause', async () => {
    const w = world();
    const clock = w.clock;
    const sleep = clock.sleep.bind(clock);
    clock.sleep = (ms) => {
      w.watch.pause();
      return sleep(ms);
    };
    await w.crash();
    expect(w.ups()).toBe(0);
    expect(w.pages().every((page) => !decodeURIComponent(page).includes(actionUrl('retry')))).toBe(
      true,
    );
  });

  it('tells the window the server is back when the tray restarts it from the crash page', async () => {
    const w = world();
    w.launcher.answer = {
      exitCode: 1,
      stdout: failedStdout('FAILED', 'no'),
      stderr: '',
      timedOut: false,
    };
    await w.crash();
    w.watch.resume(CONFIG.port);
    expect(w.recovered).toEqual([CONFIG.port]);
  });

  describe('a studio that moves its port while it runs', () => {
    /** A watch over a record that names `record`'s port; the studio answers on the new port once the watch has taken it. */
    const movedWorld = () => {
      let port = CONFIG.port;
      const moved: number[] = [];
      const holder: { w?: ReturnType<typeof world> } = {};
      const follow = createPortFollow({
        record: {
          state: () => Promise.resolve('alive'),
          livePort: () => holder.w?.record.livePort() ?? Promise.resolve(undefined),
        },
        current: () => port,
        take: (next) => {
          port = next;
          if (holder.w !== undefined) holder.w.health.answer = healthOf();
        },
        log: { info: () => undefined, warn: () => undefined, error: () => undefined },
      });
      const w = world({ follow, onMoved: (next) => moved.push(next) });
      holder.w = w;
      // the old port no longer answers; the record, rewritten by the studio, names the new one
      w.health.answer = undefined;
      w.record.alive = true;
      w.record.port = CONFIG.port + 1;
      return { w, moved, port: () => port };
    };

    it('is followed to the port the run record names: no start, no page, the window told once', async () => {
      const { w, moved, port } = movedWorld();
      await w.crash();
      expect(port()).toBe(CONFIG.port + 1);
      expect(moved).toEqual([CONFIG.port + 1]);
      expect(w.launcher.runs).toEqual([]);
      expect(w.pages()).toEqual([]);
    });

    it('is not mistaken for a death afterwards: later polls answer on the new port', async () => {
      const { w, moved } = movedWorld();
      await w.crash();
      for (let poll = 0; poll < 3; poll += 1) {
        w.clock.advance(WATCH_POLL_MS);
        await flush();
      }
      expect(moved).toEqual([CONFIG.port + 1]);
      expect(w.launcher.runs).toEqual([]);
    });
  });

  it('stops polling when disposed', async () => {
    const w = world();
    w.watch.dispose();
    w.clock.advance(WATCH_POLL_MS * 3);
    await flush();
    expect(w.health.checks).toBe(0);
  });
});
