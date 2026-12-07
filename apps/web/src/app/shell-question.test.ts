import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent } from 'vue';

import { w } from '../shared/i18n/index.ts';
import { CConfirm } from '../shared/ui/index.ts';
import { useShellQuestion } from './shell-question.ts';

import type { VueWrapper } from '@vue/test-utils';
import type { QuestionShellBridge, ShellQuestion } from '../shared/lib/index.ts';

const mounted: VueWrapper[] = [];

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  document.body.replaceChildren();
});

const QUESTION: ShellQuestion = {
  id: 7,
  message: 'Ще триває: генерація або кадри в черзі. Вихід зупинить і студію: робота перерветься.',
  confirmLabel: 'Вийти',
  cancelLabel: 'Скасувати',
};

/** A shell that asks when a test says so and records the answers it gets. */
const fakeShell = () => {
  const listeners = new Set<(question: ShellQuestion) => void>();
  const answers: [number, boolean][] = [];
  const bridge: QuestionShellBridge = {
    startDrag: () => Promise.resolve({ ok: true }),
    reveal: () => Promise.resolve({ ok: true }),
    pickFolder: () => Promise.resolve(null),
    onQuestion: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    answerQuestion: (id, yes) => {
      answers.push([id, yes]);
      return Promise.resolve({ ok: true });
    },
  };
  const ask = async (question: ShellQuestion): Promise<void> => {
    for (const listener of listeners) {
      listener(question);
    }
    await flushPromises();
  };
  return { bridge, answers, listeners, ask };
};

/** The root's part that shows the shell's questions: the composable over a `c-confirm`. */
const host = (bridge: QuestionShellBridge | undefined) => {
  const Host = defineComponent({
    components: { CConfirm },
    setup() {
      const { open, words, confirm } = useShellQuestion(bridge);
      return { open, words, confirm };
    },
    template: `<c-confirm v-model:open="open" :title="words.title" :confirm-label="words.confirmLabel"
      :cancel-label="words.cancelLabel" @confirm="confirm()" />`,
  });
  const wrapper = mount(Host, { attachTo: document.body });
  mounted.push(wrapper);
  return wrapper;
};

const find = (selector: string): HTMLElement | null =>
  document.body.querySelector<HTMLElement>(selector);

const buttons = (): string[] =>
  [...document.body.querySelectorAll('[role="alertdialog"] button')].map((button) =>
    button.textContent.trim(),
  );

describe('the shell’s questions, asked with the page’s own confirm', () => {
  it('shows the question in the shell’s words and answers yes, once, when the user goes ahead', async () => {
    const { bridge, answers, ask } = fakeShell();
    host(bridge);
    expect(find('[role="alertdialog"]')).toBeNull();

    await ask(QUESTION);
    expect(find('[role="alertdialog"]')?.textContent).toContain(QUESTION.message);
    expect(buttons()).toEqual([w().common.cancel, w().shell.busyWarning.confirm.quit]);

    find('[data-testid="confirm-action"]')?.click();
    await flushPromises();
    expect(answers).toEqual([[7, true]]);
    expect(find('[role="alertdialog"]')).toBeNull();
  });

  it('answers no on «Скасувати», on Esc and on a press outside', async () => {
    const { bridge, answers, ask } = fakeShell();
    host(bridge);

    await ask({ ...QUESTION, id: 1 });
    document.body.querySelector<HTMLElement>('[role="alertdialog"] button')?.click();
    await flushPromises();

    await ask({ ...QUESTION, id: 2 });
    find('[role="alertdialog"]')?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    await flushPromises();

    await ask({ ...QUESTION, id: 3 });
    find('[data-testid="confirm-scrim"]')?.click();
    await flushPromises();

    expect(answers).toEqual([
      [1, false],
      [2, false],
      [3, false],
    ]);
  });

  it('keeps the question on screen when the shell sends it again, and answers it once', async () => {
    const { bridge, answers, ask } = fakeShell();
    host(bridge);
    await ask(QUESTION);
    await ask(QUESTION);
    expect(document.body.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
    find('[data-testid="confirm-action"]')?.click();
    await flushPromises();
    expect(answers).toEqual([[7, true]]);
  });

  it('stops listening when the page goes, and shows nothing outside the shell', async () => {
    const { bridge, listeners } = fakeShell();
    const wrapper = host(bridge);
    expect(listeners.size).toBe(1);
    wrapper.unmount();
    mounted.splice(0);
    expect(listeners.size).toBe(0);

    host(undefined);
    await flushPromises();
    expect(find('[role="alertdialog"]')).toBeNull();
  });
});
