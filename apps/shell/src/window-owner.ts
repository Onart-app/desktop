/**
 * The one owner of what a window of the shell shows: the studio (one loader for every load) or a page of the shell's own look
 * (`shell-page.ts`). Every door that has something to say goes through it, so the window is the only place the user ever looks, and
 * a question can put the page it covered back (`window-questions.ts`). A page's buttons are links `onart-action:<name>`; the owner
 * hears them as navigations of the window, cancels them and runs the handler the door gave for that name, and only while a page of
 * the shell is showing. Everything goes through ports.
 */
import { HMR_PAGE } from './hmr.ts';
import { actionOf, pageDataUrl } from './shell-page.ts';
import { errorText } from './shell-log.ts';
import { createQuestions } from './window-questions.ts';

import type { PageAction } from './shell-page.ts';
import type { ClockPort, HealthPort, ShellPage, ShellWindow } from './ports.ts';
import type { ShellLog } from './shell-log.ts';

/** What the buttons of a page do, by name; a button with no handler here does nothing. */
export type PageActions = Partial<Record<PageAction, () => void>>;

/** A question for the user: yes goes ahead, no backs out. */
export interface Question {
  /** The question, said whole. */
  readonly message: string;
  /** The button that goes ahead. */
  readonly confirmLabel: string;
  /** The button that backs out. */
  readonly cancelLabel: string;
}

/** How the studio is loaded into the window again, as the caller needs it. */
export interface StudioLoadOptions {
  /** The window was showing the start page: the studio starts on the still wordmark instead of playing its own intro. */
  readonly handoff?: boolean;
  /** The route the SPA opens on (`memory=1`). */
  readonly query?: string;
}

/** What loading the studio needs; a window of pages only (an early failure) has none. */
export interface StudioLoader {
  /** The studio's origin now (the port can change). */
  readonly origin: () => string;
  /** Load the SPA from the Vite dev server first (the dev shell with `--hmr`). */
  readonly hmr: boolean;
  readonly health: HealthPort;
  readonly clock: ClockPort;
  /** How long after a refused load the one retry waits. */
  readonly retryMs: number;
}

/** What the window's owner is made from. */
export interface WindowOwnerDeps {
  readonly window: ShellWindow;
  readonly log: ShellLog;
  readonly studio?: StudioLoader | undefined;
}

/** What the window shows now. */
export type Showing = 'nothing' | 'studio' | 'page';

/** The owner of one window. */
export interface WindowOwner {
  readonly window: ShellWindow;
  /** Puts `page` in the window; resolves when it has loaded. A failed load is logged, never thrown. */
  readonly showPage: (page: ShellPage, actions?: PageActions) => Promise<void>;
  /** Loads the studio: the one loader. A refused load is logged and, while `/health` still answers, tried once more; never thrown. */
  readonly loadStudio: (options?: StudioLoadOptions) => Promise<void>;
  /** Shows again what the window shows now (its renderer died): the studio through the one loader, or the same page. */
  readonly reload: () => Promise<void>;
  /** Brings the window to the front, also from the minimized state or the tray; nothing happens once the window is destroyed. */
  readonly raise: () => void;
  /** Asks `question`, with the window raised: true when the user went ahead. Questions are asked one at a time. */
  readonly ask: (question: Question) => Promise<boolean>;
  /** The studio page says it can ask (the bridge's `onQuestion`, once at mount): a question still open is sent again. */
  readonly questionsReady: () => void;
  /** The studio page's answer to question `id`. */
  readonly answerQuestion: (id: number, yes: boolean) => void;
  /** What the window shows now. */
  readonly showing: () => Showing;
}

/** What the window shows, with what it takes to show it again. */
export type Shown =
  | { readonly kind: 'nothing' }
  | { readonly kind: 'studio'; readonly options: StudioLoadOptions }
  | { readonly kind: 'page'; readonly page: ShellPage; readonly actions: PageActions };

/** What a window that shows nothing yet holds once a page covering it is gone. */
const BLANK_PAGE = 'about:blank';

/** The query that tells the SPA its intro has already played in this window, on the start page. */
const INTRO_PLAYED = 'intro=played';

/** The query string of a page from the parts that are set; '' when none. */
const pageQuery = (parts: readonly (string | undefined)[]): string =>
  parts.filter((part): part is string => part !== undefined).join('&');

const withSearch = (base: string, search: string): string =>
  search === '' ? base : `${base}?${search}`;

/**
 * The studio's address. With `handoff` it carries `intro=played` and goes straight to `/app/`: the server's redirect from `/`
 * drops the query, and the SPA's hash history keeps what is after the `#`. A `query` goes the same way: `/app/?memory=1`.
 */
const studioAddress = (origin: string, options: StudioLoadOptions): string => {
  const search = pageQuery([options.handoff === true ? INTRO_PLAYED : undefined, options.query]);
  return search === '' ? origin : withSearch(`${origin}/app/`, search);
};

/** One load of the studio: the dev server's page first with `hmr`, else (or when it does not answer) the built SPA. */
const loadOnce = async (
  window: ShellWindow,
  log: ShellLog,
  loader: StudioLoader,
  options: StudioLoadOptions,
): Promise<void> => {
  if (loader.hmr) {
    const page = withSearch(
      HMR_PAGE,
      pageQuery([options.handoff === true ? INTRO_PLAYED : undefined, options.query]),
    );
    try {
      await window.loadURL(page);
      return;
    } catch (error) {
      log.warn('hmr-unavailable', { page, reason: errorText(error) });
    }
  }
  await window.loadURL(studioAddress(loader.origin(), options));
};

/** Makes the owner of `deps.window`. */
export const createWindowOwner = (deps: WindowOwnerDeps): WindowOwner => {
  const { window, log, studio } = deps;
  let shown: Shown = { kind: 'nothing' };
  /** Changes with every change of the page, so a load that was overtaken knows it. */
  let generation = 0;

  /** The window is about to show `next`. */
  const put = (next: Shown): void => {
    questions.reset();
    generation += 1;
    shown = next;
  };

  const raise = (): void => {
    // A window closed for good (the user picked «Вийти» and clicked ×) cannot be raised by the tray or a second launch.
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  };

  const showPage = (page: ShellPage, actions: PageActions = {}): Promise<void> => {
    put({ kind: 'page', page, actions });
    return window.loadURL(pageDataUrl(page)).catch((error: unknown) => {
      log.warn('page-load-failed', { reason: errorText(error) });
    });
  };

  const loadStudio = async (options: StudioLoadOptions = {}): Promise<void> => {
    if (studio === undefined) throw new Error('this window has no studio to load');
    put({ kind: 'studio', options });
    const mine = generation;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        await loadOnce(window, log, studio, options);
        return;
      } catch (error) {
        log.warn('studio-load-failed', { attempt, reason: errorText(error) });
      }
      // A server that does not answer is the watch's case; one that does is tried once more.
      if (attempt === 2 || mine !== generation || (await studio.health.check()) === undefined)
        return;
      await studio.clock.sleep(studio.retryMs);
      if (mine !== generation) return;
    }
  };

  /** Puts `what` in the window again, as it was shown. */
  const show = (what: Shown): Promise<void> => {
    if (what.kind === 'page') return showPage(what.page, what.actions);
    if (what.kind === 'studio') return loadStudio(what.options);
    // Nothing was shown yet (a question came before the start showed a page): the window goes back to that, and whatever the
    // start shows next takes it as usual.
    put(what);
    return window.loadURL(BLANK_PAGE).catch((error: unknown) => {
      log.warn('page-load-failed', { reason: errorText(error) });
    });
  };

  const questions = createQuestions({
    window,
    shown: () => shown,
    showPage,
    raise,
    restore: (covered) => {
      void show(covered);
    },
  });

  window.onNavigate((url, prevent) => {
    const action = actionOf(url);
    if (action === undefined) return;
    prevent();
    if (shown.kind === 'page') shown.actions[action]?.();
  });

  return {
    window,
    showPage,
    loadStudio,
    reload: () => show(shown),
    raise,
    ask: questions.ask,
    questionsReady: questions.questionsReady,
    answerQuestion: questions.answerQuestion,
    showing: () => shown.kind,
  };
};
