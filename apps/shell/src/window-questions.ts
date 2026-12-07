/**
 * The asking half of the window's owner (`window-owner.ts`): a question for the user (the warning before something that stops the
 * backend) is asked with the studio page's own confirm when the window shows the studio and the page has said it listens (the
 * bridge's `onQuestion`, once at mount); otherwise the shell's own question page asks and the page it covered comes back. Questions
 * are asked one at a time, and a question whose page was replaced backs out. Everything goes through ports.
 */
import { QUESTION_CHANNEL } from './bridge.ts';
import { shellPage } from './shell-page.ts';

import type { PageActions, Question, Shown } from './window-owner.ts';
import type { ShellPage, ShellWindow } from './ports.ts';

/** What the questions need of the owner they belong to. */
export interface QuestionHost {
  readonly window: ShellWindow;
  /** What the window shows now. */
  readonly shown: () => Shown;
  /** Shows `page` and resolves when it has loaded (the owner's own `showPage`). */
  readonly showPage: (page: ShellPage, actions?: PageActions) => Promise<void>;
  /** Puts back what a question covered. */
  readonly restore: (covered: Shown) => void;
  /** Brings the window to the front. */
  readonly raise: () => void;
}

/** The questions of one window. */
export interface QuestionDesk {
  /** Asks `question`, with the window raised: true when the user went ahead. */
  readonly ask: (question: Question) => Promise<boolean>;
  /** The studio page says it can ask: a question still open is sent again. */
  readonly questionsReady: () => void;
  /** The studio page's answer to question `id`. */
  readonly answerQuestion: (id: number, yes: boolean) => void;
  /** The window is about to show something else: an open question backs out, and the studio page no longer listens. */
  readonly reset: () => void;
}

/** A question not yet answered, and where it is asked. */
interface Pending {
  readonly id: number;
  readonly question: Question;
  readonly settle: (yes: boolean) => void;
  readonly via: 'studio' | 'shell';
}

/** The shell's own page for a question. The harmless choice comes first and is the main one. */
const questionPage = (question: Question): ShellPage =>
  shellPage({
    heading: question.message,
    paragraphs: [],
    buttons: [
      { action: 'no', label: question.cancelLabel },
      { action: 'yes', label: question.confirmLabel },
    ],
  });

/** Makes the questions of the window `host` belongs to. */
export const createQuestions = (host: QuestionHost): QuestionDesk => {
  const { window } = host;
  /** The studio page has said it can ask, and has not been replaced since. */
  let listening = false;
  let pending: Pending | undefined;
  let nextId = 1;
  let asking: Promise<unknown> = Promise.resolve();

  /** Asks on the shell's own page; the page it covered comes back with the answer. */
  const askOnPage = (question: Question): Promise<boolean> => {
    const covered = host.shown();
    return new Promise((resolve) => {
      const answered = (yes: boolean): void => {
        if (pending?.via !== 'shell') return;
        pending = undefined;
        resolve(yes);
        host.restore(covered);
      };
      // Showing the page drops any older question, so the new one is recorded after it.
      void host.showPage(questionPage(question), {
        yes: () => {
          answered(true);
        },
        no: () => {
          answered(false);
        },
      });
      pending = { id: nextId++, question, settle: resolve, via: 'shell' };
    });
  };

  /** Asks on the studio page's own confirm. */
  const askOnStudio = (question: Question): Promise<boolean> =>
    new Promise((resolve) => {
      const open: Pending = { id: nextId++, question, settle: resolve, via: 'studio' };
      pending = open;
      window.send(QUESTION_CHANNEL, { id: open.id, ...open.question });
    });

  const doAsk = (question: Question): Promise<boolean> => {
    host.raise();
    return host.shown().kind === 'studio' && listening
      ? askOnStudio(question)
      : askOnPage(question);
  };

  return {
    ask: (question) => {
      const run = asking.then(() => doAsk(question));
      asking = run.catch(() => undefined);
      return run;
    },
    questionsReady: () => {
      listening = host.shown().kind === 'studio';
      if (listening && pending?.via === 'studio') {
        window.send(QUESTION_CHANNEL, { id: pending.id, ...pending.question });
      }
    },
    answerQuestion: (id, yes) => {
      if (pending?.via !== 'studio' || pending.id !== id) return;
      const answered = pending;
      pending = undefined;
      answered.settle(yes);
    },
    reset: () => {
      const dropped = pending;
      pending = undefined;
      listening = false;
      dropped?.settle(false);
    },
  };
};
