import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { pressMenuKey as pressKey } from './menu-harness.ts';
import { focusIsReturned } from '../../lib/index.ts';
import CMenu from './index.vue';

import type { MenuEntry } from './menu-model.ts';

enableAutoUnmount(afterEach);

afterEach(() => {
  document.body.replaceChildren();
});

const ENTRIES: MenuEntry[] = [
  { value: 'qwen', label: 'Qwen' },
  { value: 'flux', label: 'FLUX' },
];

describe('where a closing menu gives the focus', () => {
  it('gives focus back to its anchor as a return, so the anchor’s tooltip stays down', async () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const returned: boolean[] = [];
    anchor.addEventListener('focus', () => {
      returned.push(focusIsReturned(anchor));
    });
    const wrapper = mount(CMenu, {
      attachTo: document.body,
      props: { entries: ENTRIES, anchor, open: true },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    pressKey('Escape');

    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
    expect(returned).toEqual([true]);
    expect(document.activeElement).toBe(anchor);
    expect(focusIsReturned(anchor)).toBe(false);
  });

  it('gives focus back to what had it when a context menu (a point, no element) closes on Esc', async () => {
    const tile = document.createElement('div');
    tile.tabIndex = 0;
    document.body.append(tile);
    tile.focus();
    const wrapper = mount(CMenu, {
      attachTo: document.body,
      props: { entries: ENTRIES, anchor: { x: 10, y: 10 }, open: false, mode: 'action' },
    });

    await wrapper.setProps({ open: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement).not.toBe(tile);
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );

    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
    expect(document.activeElement).toBe(tile);
  });
});
