import { enableAutoUnmount, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  findInBody as find,
  menuRows as rows,
  mountInlineMenu,
  pressMenuKey as pressKey,
} from './menu-harness.ts';
import CMenu from './index.vue';

import type { MenuEntry } from './menu-model.ts';
import type { VueWrapper } from '@vue/test-utils';

enableAutoUnmount(afterEach);

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const FOLDERS: MenuEntry[] = [
  { value: 'like', label: 'Подобається', icon: 'thumb-up', strip: true, action: true },
  { value: 'trash', label: 'У кошик', icon: 'trash', strip: true, danger: true, action: true },
  'sep',
  { value: 'one', label: 'Один', action: true },
  {
    value: 'copy',
    label: 'Копіювати',
    icon: 'copy',
    action: true,
    children: [{ value: 'copy-prompt', label: 'Копіювати промт', icon: 'copy', action: true }],
  },
];

function inline(): VueWrapper {
  return mountInlineMenu(FOLDERS, { mode: 'action' });
}

const values = (): string[] => rows().map((row) => row.dataset.menuValue ?? '');

describe('c-menu folders and the strip', () => {
  it('moves along the strip with ← →', () => {
    inline();
    rows()[0]?.focus();
    pressKey('ArrowRight');
    expect(document.activeElement).toBe(rows()[1]);
    pressKey('ArrowRight');
    expect(document.activeElement).toBe(rows()[0]);
  });

  it('opens a folder in place, reports only the row picked inside, and steps back with Esc or ←', async () => {
    const wrapper = inline();
    (find('[data-menu-value="copy"]') as HTMLElement).click();
    await nextTick();
    expect(values()).toEqual(['folder-back', 'copy-prompt']);
    expect(wrapper.emitted('action')).toBeUndefined();
    pressKey('Escape');
    await nextTick();
    expect(values()).toEqual(['like', 'trash', 'one', 'copy']);
    expect(wrapper.emitted('update:open')).toBeUndefined();
    (find('[data-menu-value="copy"]') as HTMLElement).click();
    await nextTick();
    (find('[data-menu-value="copy-prompt"]') as HTMLElement).click();
    expect(wrapper.emitted('action')?.[0]).toEqual(['copy-prompt', { shift: false }]);
    (find('[data-menu-value="folder-back"]') as HTMLElement).click();
    await nextTick();
    expect(values()).toContain('copy');
  });

  it('keeps the owner’s view in charge when it swaps its entries out of an open folder: Esc steps the owner up, and the folder shows again', async () => {
    const view: MenuEntry[] = [{ value: 'view-back', label: 'Вигляд', action: true, keep: true }];
    const wrapper = mountInlineMenu(FOLDERS, { mode: 'action' });
    (find('[data-menu-value="copy"]') as HTMLElement).click();
    await nextTick();
    await wrapper.setProps({ entries: view, stepBack: true });
    expect(values()).toEqual(['view-back']);
    pressKey('Escape');
    expect(wrapper.emitted('back')).toHaveLength(1);
    await wrapper.setProps({ entries: FOLDERS, stepBack: false });
    expect(values()).toEqual(['folder-back', 'copy-prompt']);
  });

  it('leaves no menu in the document once it is closed, by Esc or by the owner going away', async () => {
    const wrapper = mount(CMenu, {
      attachTo: document.body,
      props: { entries: FOLDERS, mode: 'action', anchor: { x: 10, y: 10 }, open: true },
    });
    await nextTick();
    expect(find('[role="menu"]')).not.toBeNull();
    await wrapper.setProps({ open: false });
    expect(find('[role="menu"]')).toBeNull();
    await wrapper.setProps({ open: true });
    await nextTick();
    wrapper.unmount();
    expect(find('[role="menu"]')).toBeNull();
  });
});
