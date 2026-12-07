import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { QUESTION_CHANNEL } from './bridge.ts';
import { words } from './speech.ts';
import { healthOf } from './testing/fakes.ts';
import { settle, statusOf } from './testing/fakes-tray.ts';
import {
  TRAY_CONFIG as CONFIG,
  recordingWatch,
  trayWorld as world,
} from './testing/fakes-tray-world.ts';

/** A launcher answer for a start that fails with a database newer than the app. */
const DATABASE_NEWER = {
  exitCode: 1,
  stdout: `${JSON.stringify({ error: { code: 'CONFLICT', message: 'x', details: { reason: 'database-newer' } } })}\n`,
  stderr: '',
  timedOut: false,
};

describe('the tray’s restart and stop: what the window says', () => {
  it('shows the start problem when the server does not come back', async () => {
    const w = world();
    w.launcher.onRun = () => {
      w.health.answer = undefined;
    };
    w.launcher.answer = DATABASE_NEWER;
    await w.choose('restart-backend');
    // the start page, then the reason, in the one window
    expect(w.windows.created).toEqual([w.window]);
    expect(w.window.loaded).toHaveLength(2);
    expect(w.page()).toContain(words().noticePage.databaseNewerHeading);
    expect(w.owner.showing()).toBe('page');
  });

  it('a failed restart’s «Спробувати знову» starts again in the same window, and the studio comes back over the reason', async () => {
    const watch = recordingWatch();
    const again = world(false, { watch });
    again.launcher.onRun = () => {
      again.health.answer = undefined;
    };
    again.launcher.answer = DATABASE_NEWER;
    await again.choose('restart-backend');
    expect(again.page()).toContain(words().noticePage.databaseNewerHeading);
    // a second failure replaces the first page; still one window, and the watch has not been resumed
    again.press('retry');
    await settle();
    expect(again.windows.created).toEqual([again.window]);
    expect(again.launcher.runs.map((run) => run.command)).toEqual(['down', 'up', 'up']);
    expect(again.page()).toContain(words().noticePage.databaseNewerHeading);
    expect(watch.calls).toEqual(['pause']);

    again.launcher.onRun = () => {
      again.health.answer = healthOf();
    };
    again.launcher.answer = {
      exitCode: 0,
      stdout: `${JSON.stringify({ state: 'running', pid: 4242 })}\n`,
      stderr: '',
      timedOut: false,
    };
    again.press('retry');
    await settle();
    expect(again.owner.showing()).toBe('studio');
    expect(watch.calls).toEqual(['pause', 'resume:9301']);
  });

  it('a failed restart’s «Відкрити журнал» opens the server log in the system’s viewer', async () => {
    const w = world();
    w.launcher.answer = { exitCode: 1, stdout: '', stderr: 'no', timedOut: false };
    w.health.answer = undefined;
    await w.choose('restart-backend');
    w.press('log');
    expect(w.app.openedPaths).toEqual([join(CONFIG.dataDir, 'logs', 'server-console.log')]);
  });

  it('a stop that did not end the server is told in the window, and the watch looks at the server again', async () => {
    for (const failed of [
      { exitCode: 1, stdout: '', stderr: 'no', timedOut: false },
      { exitCode: null, stdout: '', stderr: '', timedOut: true },
    ]) {
      const watch = recordingWatch();
      const w = world(false, { watch });
      w.launcher.answer = failed;
      await w.choose('stop-backend');
      expect(watch.calls).toEqual(['pause', 'resume:9301']);
      expect(w.page()).toContain(words().noticePage.stopFailedHeading);
      expect(w.windows.created).toEqual([w.window]);
      // «Спробувати знову» stops again
      w.launcher.answer = { exitCode: 0, stdout: '', stderr: '', timedOut: false };
      w.press('retry');
      await settle();
      expect(w.launcher.runs.map((run) => run.command)).toEqual(['down', 'down']);
      expect(watch.calls).toEqual(['pause', 'resume:9301', 'pause']);
    }
  });

  it('a stop that ended the server shows no page', async () => {
    const w = world();
    await w.choose('stop-backend');
    expect(w.window.loaded).toEqual([]);
  });
});

describe('the tray’s warning before it stops the backend', () => {
  it('asks in the window while a job runs, for a stop and for a restart, and backs out on «Скасувати»', async () => {
    for (const id of ['stop-backend', 'restart-backend'] as const) {
      const w = world();
      w.api.statusAnswer = statusOf({ running: 'job_a' });
      await w.choose(id);
      expect(w.page(), id).toContain(words().busyWarning.things.queue);
      expect(w.launcher.runs, id).toEqual([]);
      w.press('no');
      await settle();
      expect(w.launcher.runs, id).toEqual([]);
    }
  });

  it('goes ahead with the stop once the question is answered yes', async () => {
    const w = world();
    w.api.statusAnswer = statusOf({ queued: 1 });
    await w.choose('stop-backend');
    w.press('yes');
    await settle();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down']);
  });

  it('asks through the studio page itself when that page has said it listens', async () => {
    const w = world();
    w.api.statusAnswer = statusOf({ queued: 1 });
    await w.owner.loadStudio();
    w.owner.questionsReady();
    await w.choose('stop-backend');
    const pushed = w.window.sent.filter((sent) => sent.channel === QUESTION_CHANNEL);
    expect(pushed).toHaveLength(1);
    expect(w.window.loaded).toHaveLength(1);
    w.owner.answerQuestion((pushed[0]?.payload as { id: number }).id, true);
    await settle();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down']);
  });
});
