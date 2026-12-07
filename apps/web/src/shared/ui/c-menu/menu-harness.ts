import { mount } from '@vue/test-utils';

import CMenu from './index.vue';

import type { MenuEntry } from './menu-model.ts';
import type { VueWrapper } from '@vue/test-utils';

/** The menu's rows: it renders into the document (a teleport, or inline in the body), so tests read the body. */
export const menuRows = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[data-menu-row]'),
];

/** The first element of the body that matches `selector`. */
export const findInBody = (selector: string): Element | null =>
  document.body.querySelector(selector);

/** An inline menu of `entries` attached to the body; `props` overrides any of its props. */
export function mountInlineMenu(
  entries: readonly MenuEntry[],
  props: Record<string, unknown> = {},
): VueWrapper {
  return mount(CMenu, {
    attachTo: document.body,
    props: { entries, inline: true, ...props },
  });
}

/** A key pressed on the menu, as the keyboard sends it. */
export function pressMenuKey(key: string): void {
  findInBody('[role="menu"]')?.dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, bubbles: true }),
  );
}
