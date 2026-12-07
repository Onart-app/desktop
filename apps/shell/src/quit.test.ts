import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DOWN_TIMEOUT_MS, QUIT_STOPS_SERVER, installQuit } from './quit.ts';
import { launcherArgs, leadDownArgs } from './server-lifecycle.ts';
import { words } from './speech.ts';
import { FAKE_BUILD_ID, fakeShell } from './testing/fakes.ts';
import { fakeOwner } from './testing/fakes-owner.ts';
import { settle, statusOf } from './testing/fakes-tray.ts';

const CONFIG = { dataDir: join('E:\\', 'scratch', 'data'), port: 9301, buildId: FAKE_BUILD_ID };

/** A `hold` the test releases when it wants the launcher's `down` to finish. */
const gate = (): { promise: Promise<void>; release: () => void } => {
  let release = (): void => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};

describe('the policy', () => {
  it('waits for the launcher for its 45 s grace, its kill path and a margin', () => {
    // 45 s grace + 5 s wait after a kill + six PowerShell calls at the `down` limit (infra `KILL_TIMEOUT_MS`, 10 s; pinned in
    // windows-processes.test.ts): the runner must not end the launcher mid-kill
    expect(DOWN_TIMEOUT_MS).toBeGreaterThanOrEqual(45_000 + 5000 + 6 * 10_000 + 5000);
  });

  it('stops the server on quit by default, as the plan recommends, behind one constant', async () => {
    const { ports, app, launcher } = fakeShell();
    installQuit(ports, CONFIG);
    app.beforeQuit();
    await settle();
    expect(launcher.runs).toHaveLength(Number(QUIT_STOPS_SERVER));
  });
});

describe('before-quit with the server stopped on quit', () => {
  it('prevents the quit, runs `down` with the shell’s data dir and port, and only then exits', async () => {
    const { ports, app, launcher, tray } = fakeShell();
    const hold = gate();
    launcher.hold = hold.promise;
    installQuit(ports, CONFIG, true);

    expect(app.beforeQuit()).toBe(true);
    await settle();
    expect(launcher.runs).toEqual([
      { command: 'down', args: leadDownArgs(CONFIG), timeoutMs: DOWN_TIMEOUT_MS },
    ]);
    expect(app.exits).toEqual([]);

    hold.release();
    await settle();
    expect(app.exits).toEqual([0]);
    // The tray icon goes before the process, or Windows keeps a ghost icon.
    expect(tray.disposed).toBe(true);
    expect(app.quitCalls).toBe(0);
  });

  it('writes the shell’s record as null once the server is down and before the exit, and exits even when that fails', async () => {
    const { ports, app, launcher, shellRecord } = fakeShell();
    const hold = gate();
    launcher.hold = hold.promise;
    installQuit(ports, CONFIG, true);
    app.beforeQuit();
    await settle();
    expect(shellRecord.calls).toEqual([]);

    hold.release();
    await settle();
    expect(shellRecord.calls).toEqual(['clear']);
    expect(app.exits).toEqual([0]);

    const failing = fakeShell();
    const clear = (): Promise<void> => Promise.reject(new Error('EPERM'));
    const refusing = { ...failing.ports, shellRecord: { write: () => Promise.resolve(), clear } };
    await installQuit(refusing, CONFIG, true).request();
    expect(failing.app.exits).toEqual([0]);
    expect(failing.log.messages()).toContain('shell-record-clear-failed');
  });

  it("stops with --force for the user, and without it for an agent's quit (a session then stays)", async () => {
    const lead = fakeShell();
    await installQuit(lead.ports, CONFIG, true).request();
    expect(lead.launcher.runs.map((run) => run.args)).toEqual([leadDownArgs(CONFIG)]);
    expect(leadDownArgs(CONFIG)).toContain('--force');

    const agent = fakeShell();
    await installQuit(agent.ports, CONFIG, true).request({ lead: false });
    expect(agent.launcher.runs.map((run) => run.args)).toEqual([launcherArgs(CONFIG)]);
    expect(agent.app.exits).toEqual([0]);
  });

  it('prevents a second before-quit while the first is stopping, and runs one `down`', async () => {
    const { ports, app, launcher } = fakeShell();
    const hold = gate();
    launcher.hold = hold.promise;
    installQuit(ports, CONFIG, true);

    expect(app.beforeQuit()).toBe(true);
    expect(app.beforeQuit()).toBe(true);
    hold.release();
    await settle();
    expect(launcher.runs).toHaveLength(1);
    expect(app.exits).toEqual([0]);
  });

  it('exits even when `down` times out, fails or cannot start', async () => {
    for (const how of ['timeout', 'exit-code', 'reject'] as const) {
      const { ports, app, launcher } = fakeShell();
      if (how === 'reject') launcher.rejects = true;
      else {
        launcher.answer = {
          exitCode: how === 'timeout' ? null : 1,
          stdout: '',
          stderr: '',
          timedOut: how === 'timeout',
        };
      }
      installQuit(ports, CONFIG, true);
      app.beforeQuit();
      await settle();
      expect(app.exits, how).toEqual([0]);
    }
  });
});

describe('before-quit with the server left running', () => {
  it('still prevents the quit, then exits without touching the launcher', async () => {
    const { ports, app, launcher, tray } = fakeShell();
    installQuit(ports, CONFIG, false);
    expect(app.beforeQuit()).toBe(true);
    await settle();
    expect(launcher.runs).toEqual([]);
    expect(app.exits).toEqual([0]);
    expect(tray.disposed).toBe(true);
  });
});

describe('«Вийти» (request)', () => {
  /** The shell's quit over a fake window: the warning is asked in that window. */
  const quitOver = (fake: ReturnType<typeof fakeShell>) => {
    const over = fakeOwner(fake);
    return { ...over, quit: installQuit(fake.ports, CONFIG, true, over.confirm) };
  };
  /** The question a window shows: its text, or '' while it shows none. */
  const asked = (over: ReturnType<typeof fakeOwner>): string => over.lastPage();

  it('leaves at once, with no question, when nothing is in flight', async () => {
    const fake = fakeShell();
    const { quit, window } = quitOver(fake);
    await quit.request();
    expect(window.loaded).toEqual([]);
    expect(fake.launcher.runs).toHaveLength(1);
    expect(fake.app.exits).toEqual([0]);
  });

  it('warns in the window when a job runs or waits, and does nothing if the user backs out', async () => {
    const fake = fakeShell();
    fake.api.statusAnswer = statusOf({ running: 'job_a' });
    const over = quitOver(fake);
    const request = over.quit.request();
    await settle();
    expect(asked(over)).toContain(words().busyWarning.things.queue);
    expect(asked(over)).toContain(words().busyWarning.confirm.quit);
    expect(asked(over)).toContain(words().busyWarning.cancel);
    over.press('no');
    await request;
    expect(fake.launcher.runs).toEqual([]);
    expect(fake.app.exits).toEqual([]);
    expect(over.quit.isQuitting()).toBe(false);
  });

  it('stops the server and exits after the user confirms the warning', async () => {
    const fake = fakeShell();
    fake.api.statusAnswer = statusOf({ queued: 3 });
    const over = quitOver(fake);
    const request = over.quit.request();
    await settle();
    over.press('yes');
    await request;
    expect(fake.launcher.runs).toHaveLength(1);
    expect(fake.app.exits).toEqual([0]);
  });

  it('warns of a download of models and of a save in flight, though the queue is idle', async () => {
    const downloads = fakeShell();
    downloads.api.downloadsAnswer = 2;
    const first = quitOver(downloads);
    void first.quit.request();
    await settle();
    expect(asked(first)).toContain(words().busyWarning.things.downloads);

    const saving = fakeShell();
    const second = quitOver(saving);
    second.saves.active = 1;
    void second.quit.request();
    await settle();
    expect(asked(second)).toContain(words().busyWarning.things.saves);
    expect(asked(second)).not.toContain(words().busyWarning.things.queue);
  });

  it('asks nothing when the server stays up: no job is lost', async () => {
    const fake = fakeShell();
    fake.api.statusAnswer = statusOf({ running: 'job_a' });
    const over = fakeOwner(fake);
    const quit = installQuit(fake.ports, CONFIG, false, over.confirm);
    await quit.request();
    expect(over.window.loaded).toEqual([]);
    expect(fake.launcher.runs).toEqual([]);
    expect(fake.app.exits).toEqual([0]);
  });

  it('leaves without a question when the server does not answer', async () => {
    const fake = fakeShell();
    fake.api.statusAnswer = undefined;
    const { quit, window } = quitOver(fake);
    await quit.request();
    expect(window.loaded).toEqual([]);
    expect(fake.app.exits).toEqual([0]);
  });

  it('ignores a second request while leaving', async () => {
    const { ports, launcher } = fakeShell();
    const hold = gate();
    launcher.hold = hold.promise;
    const quit = installQuit(ports, CONFIG, true);
    const first = quit.request();
    await settle();
    await quit.request();
    hold.release();
    await first;
    expect(launcher.runs).toHaveLength(1);
  });
});

describe('query-session-end (logoff, shutdown)', () => {
  it('starts `down` at once, even when a quit would leave the server running', async () => {
    const { ports, app, launcher } = fakeShell();
    const quit = installQuit(ports, CONFIG, false);
    quit.sessionEnding();
    await settle();
    expect(launcher.runs).toEqual([
      { command: 'down', args: leadDownArgs(CONFIG), timeoutMs: DOWN_TIMEOUT_MS },
    ]);
    // The logoff may still be vetoed: the shell stays, and the tray can start the server again.
    expect(app.exits).toEqual([]);
    expect(quit.isQuitting()).toBe(false);
  });

  it('runs one `down` however often it is asked, and a quit during it waits for it', async () => {
    const { ports, app, launcher } = fakeShell();
    const hold = gate();
    launcher.hold = hold.promise;
    const quit = installQuit(ports, CONFIG, true);
    quit.sessionEnding();
    quit.sessionEnding();
    app.beforeQuit();
    await settle();
    expect(app.exits).toEqual([]);
    hold.release();
    await settle();
    expect(launcher.runs).toHaveLength(1);
    expect(app.exits).toEqual([0]);
  });

  it('runs a fresh `down` for a quit after a vetoed logoff', async () => {
    const { ports, app, launcher } = fakeShell();
    const quit = installQuit(ports, CONFIG, true);
    quit.sessionEnding();
    await settle();
    app.beforeQuit();
    await settle();
    expect(launcher.runs).toHaveLength(2);
    expect(app.exits).toEqual([0]);
  });
});

describe('a quit after which something of ours still runs', () => {
  const left = [{ kind: 'engine', pid: 11 }] as const;
  /** A quit with a report that records what it was shown and answers what the test says. */
  const reported = (answers: ('retry' | 'exit')[]) => {
    const fake = fakeShell();
    const shown: (readonly { kind: string }[])[] = [];
    const report = {
      show: (found: readonly { kind: string }[]) => {
        shown.push(found);
        return Promise.resolve(answers.shift() ?? 'exit');
      },
      raise: () => undefined,
    };
    const quit = installQuit({ ...fake.ports, report }, CONFIG, true);
    return { ...fake, quit, shown };
  };

  it('exits when nothing runs, with the one check after `down` and no `reap`', async () => {
    const { app, launcher, leftovers, quit, shown } = reported([]);
    await quit.request();
    expect(launcher.runs.map((run) => run.command)).toEqual(['down']);
    expect(leftovers.finds).toBe(1);
    expect(shown).toEqual([]);
    expect(app.exits).toEqual([0]);
  });

  it('has the launcher end what runs by its records, and exits when that was enough', async () => {
    const { app, launcher, leftovers, quit, shown } = reported([]);
    leftovers.sequence = [[...left], []];
    await quit.request();
    expect(launcher.runs.map((run) => run.command)).toEqual(['down', 'reap']);
    expect(shown).toEqual([]);
    expect(app.exits).toEqual([0]);
  });

  it('shows what still runs after the reap, stops again on «Спробувати ще» and leaves on «Вийти все одно»', async () => {
    const { app, launcher, leftovers, quit, shown } = reported(['retry', 'exit']);
    leftovers.sequence = [[...left], [...left], [...left], [...left]];
    const asked = quit.request();
    await settle();
    expect(app.exits).toEqual([0]);
    expect(launcher.runs.map((run) => run.command)).toEqual(['down', 'reap', 'down', 'reap']);
    expect(shown).toHaveLength(2);
    await asked;
  });

  it('the window hides to the tray, not closes, while the page waits for the choice', async () => {
    const { ports, app, leftovers } = fakeShell();
    const choice = gate();
    leftovers.sequence = [[...left], [...left]];
    const report = {
      show: () => choice.promise.then(() => 'exit' as const),
      raise: () => undefined,
    };
    const quit = installQuit({ ...ports, report }, CONFIG, true);
    void quit.request();
    await settle();
    expect(quit.isQuitting()).toBe(false);
    expect(app.exits).toEqual([]);
    choice.release();
    await settle();
    expect(app.exits).toEqual([0]);
  });

  it('an agent’s quit checks nothing: its studio may stay on purpose', async () => {
    const { ports, leftovers, launcher } = fakeShell();
    leftovers.sequence = [[...left]];
    await installQuit(ports, CONFIG, true).request({ lead: false });
    expect(leftovers.finds).toBe(0);
    expect(launcher.runs.map((run) => run.command)).toEqual(['down']);
  });
});
