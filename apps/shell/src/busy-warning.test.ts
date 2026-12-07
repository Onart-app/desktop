import { describe, expect, it } from 'vitest';

import { anyWork, stopConfirmer, workInFlight } from './busy-warning.ts';
import { createSaveTally } from './downloads.ts';
import { words } from './speech.ts';
import { fakeShell } from './testing/fakes.ts';
import { statusOf } from './testing/fakes-tray.ts';

import type { Question } from './window-owner.ts';

/** The warning over a fake studio; `answers` is what the user says to each question, which `asked` keeps. */
const setup = (answer = true) => {
  const { api } = fakeShell();
  const saves = createSaveTally();
  const asked: Question[] = [];
  const confirm = stopConfirmer({
    api,
    saves,
    ask: (question) => {
      asked.push(question);
      return Promise.resolve(answer);
    },
  });
  return { api, saves, asked, confirm };
};

describe('the warning before a stop', () => {
  it('lets the stop go at once, with no question, when nothing is in flight', async () => {
    const { confirm, asked } = setup(false);
    expect(await confirm('quit')).toBe(true);
    expect(asked).toEqual([]);
  });

  it('names every kind of work in flight and what this stop does to it', async () => {
    const { confirm, asked, api, saves } = setup();
    api.statusAnswer = statusOf({ running: 'job_a' });
    api.downloadsAnswer = 2;
    saves.active = 1;
    await confirm('restart');
    expect(asked).toHaveLength(1);
    const [question] = asked;
    const text = words().busyWarning;
    expect(question?.message).toContain(text.things.queue);
    expect(question?.message).toContain(text.things.downloads);
    expect(question?.message).toContain(text.things.saves);
    expect(question?.message).toContain(text.consequence.restart);
    expect(question?.confirmLabel).toBe(text.confirm.restart);
    expect(question?.cancelLabel).toBe(text.cancel);
  });

  it('words the question for each stop: leaving the app, stopping the backend, restarting it', async () => {
    const { confirm, asked, api } = setup();
    api.downloadsAnswer = 1;
    await confirm('quit');
    await confirm('stop');
    await confirm('restart');
    const { confirm: labels } = words().busyWarning;
    expect(asked.map((question) => question.confirmLabel)).toEqual([
      labels.quit,
      labels.stop,
      labels.restart,
    ]);
    expect(new Set(asked.map((question) => question.message)).size).toBe(3);
  });

  it('gives the user’s answer back', async () => {
    const backOut = setup(false);
    backOut.saves.active = 1;
    expect(await backOut.confirm('stop')).toBe(false);
    const goOn = setup(true);
    goOn.saves.active = 1;
    expect(await goOn.confirm('stop')).toBe(true);
  });

  it('asks for a save alone, though the studio does not answer', async () => {
    const { confirm, asked, api, saves } = setup();
    api.statusAnswer = undefined;
    saves.active = 1;
    await confirm('quit');
    expect(asked[0]?.message).toContain(words().busyWarning.things.saves);
    expect(asked[0]?.message).not.toContain(words().busyWarning.things.queue);
  });

  it('does not ask about downloads of a studio that does not answer', async () => {
    const { confirm, asked, api } = setup();
    api.statusAnswer = undefined;
    api.downloadsAnswer = 3;
    expect(await confirm('quit')).toBe(true);
    expect(asked).toEqual([]);
  });
});

describe('workInFlight', () => {
  it('reads the queue, the downloads and the saves apart', async () => {
    const { api, saves } = setup();
    expect(anyWork(await workInFlight(api, saves))).toBe(false);
    api.statusAnswer = statusOf({ queued: 1 });
    expect(await workInFlight(api, saves)).toEqual({ queue: true, downloads: false, saves: false });
    api.statusAnswer = statusOf();
    api.downloadsAnswer = 1;
    expect(await workInFlight(api, saves)).toEqual({ queue: false, downloads: true, saves: false });
    api.downloadsAnswer = undefined;
    saves.active = 2;
    expect(await workInFlight(api, saves)).toEqual({ queue: false, downloads: false, saves: true });
  });
});
