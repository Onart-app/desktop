import { afterEach, beforeEach, expect, vi } from 'vitest';

import { until } from '../testing/until.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { mountGallery, stubScrollArea } from './gallery-harness.ts';
import { HOME_URL, setHost } from './settings-harness.ts';

import type { GalleryStudio, MountedGallery } from './gallery-harness.ts';

const mounted: MountedGallery[] = [];

/** Registers the hooks every test of the projects' rename and delete needs: the scroll area, a clean page and this PC as the host after. */
export function useProjectsHarness(): void {
  beforeEach(() => {
    stubScrollArea();
  });
  afterEach(() => {
    for (const one of mounted.splice(0).reverse()) {
      one.cleanup();
    }
    clearToasts();
    setHost(HOME_URL);
    vi.unstubAllGlobals();
    localStorage.clear();
    document.body.innerHTML = '';
  });
}

/**
 * Mounts the SPA on a studio from `fakeProjectsStudio()` (open on «Банер» unless `path` says otherwise) and waits for
 * the three project rows (or the `rows` a test with several workspaces expects). Returns the world with the mounted page.
 */
export async function openProjects<
  W extends {
    studio: GalleryStudio;
    banner: { id: string; name: string };
    poster: { name: string };
  },
>(
  world: W,
  path?: (bannerId: string) => string,
  rows: readonly string[] = ['Sandbox', world.banner.name, world.poster.name],
) {
  const one = await mountGallery(
    world.studio,
    path === undefined ? `/p/${world.banner.id}` : path(world.banner.id),
  );
  mounted.push(one);
  await until(() => {
    expect(names(one.root)).toEqual(rows);
  });
  return { ...world, ...one };
}

/** The names of the project rows, in order (a row being renamed shows its field's text). */
export const names = (root: ParentNode): string[] =>
  [...root.querySelectorAll('[data-testid="projects"] [data-project-id]')].map((row) => {
    const input = row.querySelector('input');
    return (
      (input === null ? row.querySelector('.c-nav-row__name')?.textContent : input.value)?.trim() ??
      ''
    );
  });

/** The row of project `id`. */
export function rowOf(root: ParentNode, id: string): HTMLElement {
  const row = root.querySelector<HTMLElement>(`[data-project-id="${id}"]`);
  if (row === null) {
    throw new Error(`no row for ${id}`);
  }
  return row;
}

/** A right click at (40, 50), as a mouse sends it. */
export function rightClick(el: Element): MouseEvent {
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: 40,
    clientY: 50,
  });
  el.dispatchEvent(event);
  return event;
}

/** The labels of the open menu's rows. */
export const menuRows = (): string[] =>
  [...document.querySelectorAll('.c-menu__label')].map((label) => label.textContent.trim());

/** The open menu's row with this label. */
export function menuRow(label: string): HTMLElement {
  const row = [...document.querySelectorAll<HTMLElement>('[data-menu-row]')].find(
    (one) => one.querySelector('.c-menu__label')?.textContent.trim() === label,
  );
  if (row === undefined) {
    throw new Error(`no menu row «${label}»`);
  }
  return row;
}

/** The text of the toast host. */
export const toastText = (): string => document.querySelector('.c-toast-host')?.textContent ?? '';

/** Types into an input the way the browser sends it. */
export function typeInto(input: HTMLInputElement, text: string): void {
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** A key on an element, bubbling. */
export function key(el: Element, name: string): void {
  el.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, code: name, bubbles: true, cancelable: true }),
  );
}
