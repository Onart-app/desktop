import type { InjectionKey } from 'vue';

/**
 * What `createStudioApp` provides when the start splash is due: the promise of the first route mounted. `c-app-root` shows the splash
 * only while this is provided.
 */
export const START_SPLASH: InjectionKey<Promise<void>> = Symbol('start-splash');

/**
 * Provided together with {@link START_SPLASH} when the shell's start page already played the intro in this window
 * (`intro=played`): the splash then starts on the still wordmark.
 */
export const START_SPLASH_STILL: InjectionKey<boolean> = Symbol('start-splash-still');

/**
 * The key of the page's session flag (`sessionStorage`, so it belongs to one window or tab): set when the start splash was
 * shown, so a reload of that window (Ctrl+R, F5) goes straight to the app.
 */
export const START_SPLASH_KEY = 'onart.start-splash';

/**
 * How long the splash fades out, ms. The splash's Sass uses `dur(slow)`, which is 200 ms: a test keeps the two equal.
 */
export const START_SPLASH_FADE_MS = 200;

/** The longest the splash holds for an app that never says it is ready, ms: then it leaves anyway. */
export const START_SPLASH_MAX_MS = 10_000;

/**
 * Whether this is the first load in this window (the intro plays at the app's start, not on a reload): true once
 * per window, and it sets the flag the same call. False when the flag is already set or the storage cannot be used (a
 * blocked store would otherwise replay a 2.4 s intro on every reload).
 */
export function startSplashDue(storage: () => Storage = () => window.sessionStorage): boolean {
  try {
    const store = storage();
    if (store.getItem(START_SPLASH_KEY) !== null) {
      return false;
    }
    store.setItem(START_SPLASH_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/**
 * The query parameter the shell adds when it loads the studio into its start page's window: the Onart
 * intro has already played there, so the splash starts on the still wordmark. It sits before the `#` of the hash history.
 */
const INTRO_PARAM = 'intro';

/** The value of {@link INTRO_PARAM} that means «played». The shell writes the same (`apps/shell/src/shell.ts`); a test of its own holds each side. */
const INTRO_PLAYED = 'played';

/**
 * `href` without {@link INTRO_PARAM}: the path, the other parameters and the hash stay as they were.
 */
export function withoutIntroParam(href: string): string {
  const url = new URL(href, 'http://studio.invalid');
  url.searchParams.delete(INTRO_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Ends the shell's hand-off: the session flag is set, so a reload goes straight to the app, and
 * {@link INTRO_PARAM} leaves the address (`history.replaceState`, the history's own state kept). Called when the splash that
 * started on the still wordmark leaves. Never throws: a blocked store or a refused `replaceState` only costs the flag.
 */
export function endStartHandoff(
  storage: () => Storage = () => window.sessionStorage,
  page: Pick<Window, 'location' | 'history'> = window,
): void {
  try {
    storage().setItem(START_SPLASH_KEY, '1');
  } catch {
    // a blocked store: the next load simply has no flag
  }
  try {
    page.history.replaceState(page.history.state, '', withoutIntroParam(page.location.href));
  } catch {
    // the address keeps the parameter: harmless, the flag or the next load clears it
  }
}

/** What the start splash does on this load: `true` plays the intro, `'still'` starts on the still wordmark, `false` is no splash. */
export type StartSplash = boolean | 'still';

/**
 * Whether the start splash plays at all, and how. The user's builds: {@link startSplashDue}. With `intro=played` in the
 * page URL the shell's own start page has already played the intro in this window: the splash is the `'still'` one (the
 * wordmark held until the app is ready, then the fade); it sets the flag when it leaves, not here. If the flag is already set
 * (a window that was loaded before) there is no splash, and the parameter goes at once. An agent instance's SPA build
 * (`agent` is {@link agentBuild}'s answer) plays it only when the page URL carries `?splash=1` (a tester opts in, the
 * live-check skill says how), so `data-onart-ready` keeps meaning that the page takes input and can be shot; the flag is
 * not touched when it does not play.
 */
export function startSplashWanted(
  agent: boolean,
  search: string = window.location.search,
  storage: () => Storage = () => window.sessionStorage,
): StartSplash {
  const params = new URLSearchParams(search);
  if (agent && params.get('splash') !== '1') {
    return false;
  }
  if (params.get(INTRO_PARAM) !== INTRO_PLAYED) {
    return startSplashDue(storage);
  }
  if (flagSet(storage)) {
    endStartHandoff(storage);
    return false;
  }
  return 'still';
}

/** Whether this window's flag is set; a store that cannot be read counts as not set. */
function flagSet(storage: () => Storage): boolean {
  try {
    return storage().getItem(START_SPLASH_KEY) !== null;
  } catch {
    return false;
  }
}
