import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';

import { language, setLanguage } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeParamsStudio } from '../testing/params-studio.ts';
import { until } from '../testing/until.ts';
import { createStudioApp } from './create-studio-app.ts';

import type { ParamsStudio } from '../testing/params-studio.ts';
import type { UiCommand, UiReplyInput } from '@onart/contracts';

const cleanups: (() => void)[] = [];

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  clearToasts();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  await setLanguage('uk', ['uk-UA']);
});

/** Mounts the whole SPA on the panel's fake studio and records the window's `ui.reply` calls. */
function mountApp(studio: ParamsStudio): { root: HTMLElement; replies: UiReplyInput[] } {
  const replies: UiReplyInput[] = [];
  const stubs = studio.client;
  studio.client = {
    ...stubs,
    ui: {
      ...stubs.ui,
      reply: (input: UiReplyInput) => {
        replies.push(input);
        return Promise.resolve({ accepted: true });
      },
    },
  };
  const history = createMemoryHistory();
  history.push('/');
  const built = createStudioApp({ client: studio.client, history, retryDelay: () => 5 });
  const root = document.createElement('div');
  document.body.append(root);
  built.app.mount(root);
  const stop = built.start();
  cleanups.push(() => {
    stop();
    built.app.unmount();
    built.queryClient.clear();
    root.remove();
  });
  return { root, replies };
}

let counter = 0;
/** An agent's command reaching the window as the event the studio publishes, stamped `ageMs` ago. */
function command(studio: ParamsStudio, body: UiCommand, ageMs = 0): string {
  counter += 1;
  const id = `cmd-${String(counter)}`;
  studio.base.emit({
    id: counter,
    type: 'ui.command',
    at: new Date(Date.now() - ageMs).toISOString(),
    data: { id, command: body },
  });
  return id;
}

const promptField = (root: HTMLElement): HTMLTextAreaElement => {
  const field = root.querySelector<HTMLTextAreaElement>('textarea[placeholder="Опис кадру"]');
  if (field === null) {
    throw new Error('no prompt field');
  }
  return field;
};

describe('an agent acting in the open window', () => {
  it('fills the panel as one act that rolls back, and refuses what the model cannot take', async () => {
    const studio = fakeParamsStudio();
    const { root, replies } = mountApp(studio);
    await until(() => {
      expect(root.querySelector('.p-studio__right .c-params-header__name')).not.toBeNull();
    });

    const filled = command(studio, {
      kind: 'fill',
      fill: { prompt: 'yellow ice cream', count: 4, aspect: '16:9' },
    });
    await until(() => {
      expect(replies.find((one) => one.id === filled)).toMatchObject({
        done: true,
        // the size the panel holds is named though the fill gave a ratio tile, not exact sides
        result: {
          panel: {
            prompt: 'yellow ice cream',
            count: 4,
            aspect: '16:9',
            width: expect.any(Number) as number,
            height: expect.any(Number) as number,
          },
        },
      });
    });
    expect(promptField(root).value).toBe('yellow ice cream');

    const refused = command(studio, { kind: 'fill', fill: { aspect: '7:3' } });
    await until(() => {
      expect(replies.find((one) => one.id === refused)).toMatchObject({
        done: false,
        reason: 'refused',
      });
    });
    expect(promptField(root).value).toBe('yellow ice cream');

    const undone = command(studio, { kind: 'undo' });
    await until(() => {
      expect(replies.find((one) => one.id === undone)).toMatchObject({ done: true });
    });
    expect(promptField(root).value).toBe('');
  });

  it('does not act on a command a resumed stream replays', async () => {
    const studio = fakeParamsStudio();
    const { root, replies } = mountApp(studio);
    await until(() => {
      expect(root.querySelector('.p-studio__right .c-params-header__name')).not.toBeNull();
    });
    command(studio, { kind: 'fill', fill: { prompt: 'old' } }, 6000);
    const fresh = command(studio, { kind: 'state' });
    await until(() => {
      expect(replies.map((one) => one.id)).toEqual([fresh]);
    });
    expect(promptField(root).value).toBe('');
  });

  it('sets the window’s look as if picked in the settings, and tells the look in force', async () => {
    const studio = fakeParamsStudio();
    const { root, replies } = mountApp(studio);
    await until(() => {
      expect(root.querySelector('.p-studio__right .c-params-header__name')).not.toBeNull();
    });

    const set = command(studio, { kind: 'look', look: { language: 'en', theme: 'light' } });
    await until(() => {
      expect(replies.find((one) => one.id === set)).toMatchObject({
        done: true,
        result: { look: { language: 'en', theme: 'light', spoken: 'en', dark: false } },
      });
    });
    expect(language.value).toBe('en');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    // a field not given stays as it is
    const back = command(studio, { kind: 'look', look: { language: 'uk' } });
    await until(() => {
      expect(replies.find((one) => one.id === back)).toMatchObject({
        done: true,
        result: { look: { language: 'uk', theme: 'light' } },
      });
    });
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});
