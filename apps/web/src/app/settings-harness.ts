import { afterEach, beforeEach, expect, vi } from 'vitest';

import { HOME_URL, setHost } from '../testing/host.ts';
import { until } from '../testing/until.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { click, mountGallery, stubScrollArea, tilesOf } from './gallery-harness.ts';

import type { GalleryStudio } from './gallery-harness.ts';
import type { Router } from 'vue-router';

type MediaListener = (event: { matches: boolean }) => void;

/** The `change` listeners alive on the stubbed `matchMedia`, by query: what a window being resized tells. */
const mediaListeners = new Set<{ query: string; listener: MediaListener }>();
let viewport = 1440;

const matchesAt = (query: string, width: number): boolean => {
  const max = /max-width:\s*(\d+)px/.exec(query);
  return max?.[1] !== undefined && width <= Number(max[1]);
};

/**
 * Sets the viewport width the layout's `matchMedia` queries (`max-width`) are judged by, and tells the listeners of every
 * query (`change`), as a window being dragged does.
 */
export const setWidth = (width: number): void => {
  viewport = width;
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return matchesAt(query, viewport);
    },
    addEventListener: (_: string, listener: MediaListener) => {
      mediaListeners.add({ query, listener });
    },
    removeEventListener: (_: string, listener: MediaListener) => {
      for (const one of mediaListeners) {
        if (one.query === query && one.listener === listener) {
          mediaListeners.delete(one);
        }
      }
    },
  }));
  for (const { query, listener } of mediaListeners) {
    listener({ matches: matchesAt(query, width) });
  }
};

const cleanups: (() => void)[] = [];

/** Unmounts every app `openApp` built, newest first. */
export function cleanupApps(): void {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
}

/** What the harness needs of a fake studio (`fakeSettingsStudio()` of the tests): the gallery fake, its frames and the open project. */
export interface HarnessStudio {
  gallery: { studio: GalleryStudio; frames: readonly unknown[] };
  project: string;
}

/** A mounted SPA on a fake studio. */
export interface Mounted<S extends HarnessStudio = HarnessStudio> {
  root: HTMLElement;
  router: Router;
  studio: S;
}

/** Mounts the whole SPA on `studio` at `path` and starts its event stream (`mountGallery`, plus the router). */
export async function openApp<S extends HarnessStudio>(
  path: string,
  studio: S,
): Promise<Mounted<S>> {
  const one = await mountGallery(studio.gallery.studio, path);
  cleanups.push(one.cleanup);
  await one.router.isReady();
  return { root: one.root, router: one.router, studio };
}

export { HOME_URL, setHost };

/**
 * Registers the hooks every test of a settings section needs: the desktop width and a clean page after (this PC as the
 * host (`HOME_URL`), no mounted app, no toast, no stub, no storage). `before` and `after` are the section's own, run in the same hooks
 * (`after` first, so it can still read the page).
 */
export function useSectionHarness(own: { before?: () => void; after?: () => void } = {}): void {
  beforeEach(() => {
    stubScrollArea();
    setWidth(1440);
    own.before?.();
  });
  afterEach(() => {
    own.after?.();
    vi.useRealTimers();
    setHost(HOME_URL);
    cleanupApps();
    clearToasts();
    vi.unstubAllGlobals();
    localStorage.clear();
    document.body.innerHTML = '';
  });
}

/** A section of the settings, open and drawn at `path` on `studio`: its root (`testid`) is on the page. */
export async function openSectionAt<S extends HarnessStudio>(
  path: string,
  testid: string,
  studio: S,
): Promise<Mounted<S>> {
  const m = await openApp(path, studio);
  await settingsReady();
  await until(() => {
    expect(find(`[data-testid="${testid}"]`)).not.toBeNull();
  });
  return m;
}

/** The element the selector finds on the page, or null. */
export const find = (selector: string): HTMLElement | null => document.body.querySelector(selector);

/** The element the selector finds on the page, or a failure that names it. */
export const onPage = (selector: string): HTMLElement => {
  const found = find(selector);
  if (found === null) {
    throw new Error(`nothing matches ${selector}`);
  }
  return found;
};
/** The gear of the top bar. */
export const gear = (): HTMLElement => onPage('[data-settings-gear]');

/** A key press on the focused element (or the page), as the browser sends it: bubbling, cancelable. */
export function pressOnFocus(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    code,
    key: code === 'Comma' ? ',' : code,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}
/** Ctrl+, on the focused element. */
export const ctrlComma = (): KeyboardEvent => pressOnFocus('Comma', { ctrlKey: true });

/** The studio page of the first project is drawn, tiles included; answers its path. */
export async function studioReady(m: Mounted): Promise<string> {
  await until(() => {
    expect(find('.p-studio')).not.toBeNull();
    expect(tilesOf(document.body)).toHaveLength(m.studio.gallery.frames.length);
  });
  return `/p/${m.studio.project}`;
}

/** The phone studio is drawn and has landed on its project (a click before that would be overtaken by the landing). */
export const phoneStudioReady = (m: Mounted): Promise<void> =>
  until(() => {
    expect(find('.p-studio')).not.toBeNull();
    expect(m.router.currentRoute.value.fullPath).toBe(`/p/${m.studio.project}`);
  });
/** The settings window (the modal the app root mounts over the page). */
export const modal = (): HTMLElement => onPage('[data-settings-modal]');

/** A press and release on `target` as a pointer makes them: `pointerdown`, then `click`. */
export function pressOn(target: Element): void {
  target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

/** The settings modal has drawn a section. */
export const settingsReady = (): Promise<void> =>
  until(() => {
    expect(find('[data-testid="settings-section"]')).not.toBeNull();
  });

/** The studio page has redirected to its first project (a link to `/` lands there once the projects are known). */
const landed = (m: Mounted): Promise<void> =>
  until(() => {
    expect(m.router.currentRoute.value.path).toBe(`/p/${m.studio.project}`);
  });

/** A link has landed: the modal is drawn with a section and the page behind is on its first project (the query kept). */
export async function linkReady(m: Mounted): Promise<void> {
  await settingsReady();
  await landed(m);
}

/** The studio page of the first project is back, with no query. */
export const atStudio = (m: Mounted): Promise<void> =>
  until(() => {
    expect(m.router.currentRoute.value.fullPath).toBe(`/p/${m.studio.project}`);
    expect(find('.p-studio')).not.toBeNull();
    expect(find('[data-settings-modal]')).toBeNull();
  });
/** The title of the open section, as the desktop modal draws it. */
export const sectionTitle = (): string | undefined => find('.p-settings__title')?.textContent;

/** A stand-in for `IntersectionObserver` that remembers what it watches and lets a test say the marker came into view. */
export function stubObserver(): { target: () => Element | undefined; reach: () => void } {
  const live = new Set<{ el: Element; call: IntersectionObserverCallback }>();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly el: { el: Element; call: IntersectionObserverCallback }[] = [];
      private readonly call: IntersectionObserverCallback;
      constructor(call: IntersectionObserverCallback) {
        this.call = call;
      }
      observe(el: Element): void {
        const one = { el, call: this.call };
        this.el.push(one);
        live.add(one);
      }
      disconnect(): void {
        for (const one of this.el.splice(0)) {
          live.delete(one);
        }
      }
    },
  );
  return {
    target: () => [...live].at(-1)?.el,
    reach: () => {
      const one = [...live].at(-1);
      one?.call(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    },
  };
}

/** Chooses a type of «Локальні моделі» (the word of its row) in the type select of the open catalog's head. */
export async function pickLocalType(name: string): Promise<void> {
  click(onPage('[data-testid="local-type"]'));
  await until(() => {
    expect(find('[role="menu"]')).not.toBeNull();
  });
  const rows = [
    ...document.body.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]'),
  ];
  const row = rows.find((one) => one.textContent.includes(name));
  if (row === undefined) {
    throw new Error(`no type ${name} in the select`);
  }
  click(row);
}
