import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { questionShellBridge } from '../shared/lib/index.ts';

import type { Ref } from 'vue';
import type { QuestionShellBridge, ShellQuestion } from '../shared/lib/index.ts';

/** The words of the question on screen, as the props of `c-confirm` take them. */
export interface ShellQuestionWords {
  readonly title: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
}

/** What the root draws for the shell's questions. */
export interface ShellQuestionHost {
  /** Whether the confirm is on screen (the model of `c-confirm`). */
  readonly open: Ref<boolean>;
  /** The words of the question now asked; the last one's, once it is closed. */
  readonly words: Ref<ShellQuestionWords>;
  /** The user went ahead (the confirm's `confirm`). */
  readonly confirm: () => void;
}

const NO_WORDS: ShellQuestionWords = { title: '', confirmLabel: '', cancelLabel: '' };

/**
 * The shell's questions, asked with the page's own confirm: before the Electron shell stops the backend while work would be
 * lost (a quit, a restart from the tray), it asks the page, and the answer goes back over the bridge. The root calls it once; it
 * starts listening when mounted, which also tells the shell the page can ask. «Скасувати», Esc and a press outside answer no, the
 * other choice answers yes, each question once. Outside the shell (a browser, the phone, a shell that asks on a page of its own)
 * nothing is heard and `open` stays false. `bridge` is the shell's unless a test brings its own.
 */
export function useShellQuestion(
  bridge: QuestionShellBridge | undefined = questionShellBridge(),
): ShellQuestionHost {
  const open = ref(false);
  const words = ref<ShellQuestionWords>(NO_WORDS);
  /** The question waiting for its answer. */
  let asked: number | undefined;
  let stop = (): void => undefined;

  const answer = (yes: boolean): void => {
    const id = asked;
    if (id === undefined) {
      return;
    }
    asked = undefined;
    // A lost answer leaves the shell's question open until its page changes; the page has nothing more to tell the user.
    void bridge?.answerQuestion(id, yes).catch(() => undefined);
  };

  const hear = (question: ShellQuestion): void => {
    // The shell sends the open question again when the page announces itself: the one on screen stays as it is.
    if (asked === question.id) {
      return;
    }
    asked = question.id;
    words.value = {
      title: question.message,
      confirmLabel: question.confirmLabel,
      cancelLabel: question.cancelLabel,
    };
    open.value = true;
  };

  // The confirm closes itself before it emits `confirm`, and a watcher runs after both: whatever closed it with no `confirm()`
  // before is a «no».
  watch(open, (shown) => {
    if (!shown) {
      answer(false);
    }
  });

  onMounted(() => {
    stop = bridge?.onQuestion(hear) ?? stop;
  });
  onBeforeUnmount(() => {
    stop();
  });

  return {
    open,
    words,
    confirm: () => {
      answer(true);
    },
  };
}
