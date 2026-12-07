import { describe, expect, it } from 'vitest';

import { QUESTION_CHANNEL } from './bridge.ts';
import { shellPage } from './shell-page.ts';
import { fakeShell } from './testing/fakes.ts';
import { FAKE_ORIGIN, fakeOwner } from './testing/fakes-owner.ts';
import { settle } from './testing/fakes-tray.ts';
import { WATCH_POLL_MS } from './server-watch.ts';

import type { Question } from './window-owner.ts';

const PAGE = shellPage({
  heading: 'Сторінка',
  paragraphs: [],
  buttons: [{ action: 'retry', label: 'Ще' }],
});
const QUESTION: Question = { message: 'Stop?', confirmLabel: 'Yes', cancelLabel: 'No' };

const setup = () => {
  const fake = fakeShell();
  return { fake, ...fakeOwner(fake) };
};

describe('a page of the shell', () => {
  it('is loaded as a data page, and its button runs the handler it was given and never navigates', () => {
    const { owner, window, press } = setup();
    let pressed = 0;
    void owner.showPage(PAGE, {
      retry: () => {
        pressed += 1;
      },
    });
    expect(window.loaded[0]).toMatch(/^data:text\/html/);
    expect(owner.showing()).toBe('page');
    expect(press('retry')).toBe(true);
    expect(pressed).toBe(1);
  });

  it('ignores a button the page has no handler for, and every address that is not a button', () => {
    const { owner, window, press } = setup();
    void owner.showPage(PAGE, {});
    expect(press('quit')).toBe(true);
    expect(window.navigateTo('http://127.0.0.1:9240/')).toBe(false);
  });

  it('runs no handler while the studio is showing', async () => {
    const { owner, press } = setup();
    let pressed = 0;
    void owner.showPage(PAGE, {
      retry: () => {
        pressed += 1;
      },
    });
    await owner.loadStudio();
    press('retry');
    expect(pressed).toBe(0);
  });

  it('logs a page that did not load and never throws', async () => {
    const { owner, fake } = setup();
    fake.windows.failLoads.push(FAKE_ORIGIN);
    await owner.loadStudio();
    expect(fake.log.messages()).toContain('studio-load-failed');
  });
});

describe('the one loader of the studio', () => {
  it('loads the origin, or /app/ with the intro mark and the route asked for', async () => {
    const { owner, window } = setup();
    await owner.loadStudio();
    await owner.loadStudio({ handoff: true });
    await owner.loadStudio({ handoff: true, query: 'memory=1' });
    expect(window.loaded).toEqual([
      FAKE_ORIGIN,
      `${FAKE_ORIGIN}/app/?intro=played`,
      `${FAKE_ORIGIN}/app/?intro=played&memory=1`,
    ]);
    expect(owner.showing()).toBe('studio');
  });

  it('tries once more after a poll when the refused load happened while the server still answers', async () => {
    const { owner, window, fake } = setup();
    fake.windows.failLoads.push(FAKE_ORIGIN);
    const before = fake.clock.now();
    await owner.loadStudio();
    expect(window.loaded).toEqual([FAKE_ORIGIN, FAKE_ORIGIN]);
    expect(fake.clock.now() - before).toBe(WATCH_POLL_MS);
    expect(fake.log.messages().filter((msg) => msg === 'studio-load-failed')).toHaveLength(2);
  });

  it('leaves a refused load to the watch when the server does not answer', async () => {
    const { owner, window, fake } = setup();
    fake.windows.failLoads.push(FAKE_ORIGIN);
    fake.health.answer = undefined;
    await owner.loadStudio();
    expect(window.loaded).toEqual([FAKE_ORIGIN]);
  });
});

describe('a question', () => {
  it('goes to the studio page when it listens: pushed to it, answered by it, nothing else shown', async () => {
    const { owner, window } = setup();
    await owner.loadStudio();
    owner.questionsReady();
    const answer = owner.ask(QUESTION);
    await settle();
    const [pushed] = window.sent.filter((sent) => sent.channel === QUESTION_CHANNEL);
    expect(pushed?.payload).toMatchObject({
      message: 'Stop?',
      confirmLabel: 'Yes',
      cancelLabel: 'No',
    });
    expect(window.calls).toContain('show');
    expect(window.loaded).toEqual([FAKE_ORIGIN]);
    owner.answerQuestion((pushed?.payload as { id: number }).id, true);
    await expect(answer).resolves.toBe(true);
  });

  it('is sent again to a page that reloaded and says it listens again', async () => {
    const { owner, window } = setup();
    await owner.loadStudio();
    owner.questionsReady();
    const answer = owner.ask(QUESTION);
    await settle();
    owner.questionsReady();
    const pushes = window.sent.filter((sent) => sent.channel === QUESTION_CHANNEL);
    expect(pushes).toHaveLength(2);
    owner.answerQuestion((pushes[1]?.payload as { id: number }).id, false);
    await expect(answer).resolves.toBe(false);
  });

  it('is asked on the shell’s own page when the studio page has not said it listens, and the studio comes back', async () => {
    const { owner, window, press } = setup();
    await owner.loadStudio({ handoff: true });
    const answer = owner.ask(QUESTION);
    await settle();
    expect(owner.showing()).toBe('page');
    expect(window.sent.filter((sent) => sent.channel === QUESTION_CHANNEL)).toEqual([]);
    expect(window.loaded.at(-1)).toContain(encodeURIComponent('Stop?'));
    press('yes');
    await expect(answer).resolves.toBe(true);
    await settle();
    expect(window.loaded.at(-1)).toBe(`${FAKE_ORIGIN}/app/?intro=played`);
    expect(owner.showing()).toBe('studio');
  });

  it('is asked on the shell’s own page over a page of the shell, which comes back with its buttons', async () => {
    const { owner, window, press } = setup();
    let retried = 0;
    void owner.showPage(PAGE, {
      retry: () => {
        retried += 1;
      },
    });
    const answer = owner.ask(QUESTION);
    await settle();
    press('no');
    await expect(answer).resolves.toBe(false);
    await settle();
    expect(window.loaded.at(-1)).toBe(window.loaded[0]);
    press('retry');
    expect(retried).toBe(1);
  });

  it('asked before the window shows anything leaves the window showing nothing after the answer, and the start takes it as usual', async () => {
    const { owner, window, press } = setup();
    expect(owner.showing()).toBe('nothing');
    const answer = owner.ask(QUESTION);
    await settle();
    expect(owner.showing()).toBe('page');
    press('yes');
    await expect(answer).resolves.toBe(true);
    await settle();
    expect(owner.showing()).toBe('nothing');
    expect(window.loaded.at(-1)).toBe('about:blank');
    await owner.loadStudio();
    expect(window.loaded.at(-1)).toBe(FAKE_ORIGIN);
    expect(owner.showing()).toBe('studio');
  });

  it('raises the window, also from the tray', async () => {
    const { owner, window } = setup();
    window.hide();
    window.minimize();
    void owner.ask(QUESTION);
    await settle();
    expect(window.hidden).toBe(false);
    expect(window.minimized).toBe(false);
  });

  it('backs out when another page takes the window, and a second question waits for the first', async () => {
    const { owner, window, press } = setup();
    await owner.loadStudio();
    const first = owner.ask(QUESTION);
    const second = owner.ask({ ...QUESTION, message: 'Again?' });
    await settle();
    void owner.showPage(PAGE);
    await expect(first).resolves.toBe(false);
    await settle();
    expect(window.loaded.at(-1)).toContain(encodeURIComponent('Again?'));
    press('yes');
    await expect(second).resolves.toBe(true);
  });
});
