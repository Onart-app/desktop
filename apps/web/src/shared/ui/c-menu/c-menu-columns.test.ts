import { enableAutoUnmount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../i18n/index.ts';
import { findInBody as find, menuRows as rows, mountInlineMenu } from './menu-harness.ts';

import type { MenuEntry } from './menu-model.ts';

enableAutoUnmount(afterEach);

afterEach(() => {
  document.body.replaceChildren();
});

describe('c-menu rows that end with an arrow (more: page)', () => {
  const PAGED: MenuEntry[] = [
    { value: 'a', label: 'Банер', icon: 'profile-own', more: 'page', meta: ['1 px', '2'] },
    {
      value: 'b',
      label: 'Стандарт',
      icon: 'profile-standard',
      meta: ['1 px', '2'],
      trail: { value: 'copy:b', label: 'Дублювати', icon: 'duplicate', quiet: true },
    },
  ];

  it('draws the inward arrow in the square a trail has, never a «⋯», and asks for the page from it', () => {
    const wrapper = mountInlineMenu(PAGED);
    const arrow = rows()[0]?.querySelector<HTMLElement>('.c-menu__trail');
    expect(arrow?.getAttribute('aria-label')).toBe(w().web.shared.ui.actions);
    expect(rows()[0]?.querySelector('.c-menu__more')).toBeNull();
    expect(rows()[1]?.querySelector('.c-menu__trail')).not.toBeNull();
    arrow?.click();
    expect(wrapper.emitted('ask')?.[0]?.[0]).toBe('a');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  });

  it('applies on a press of the row, asks on a right click and hands → to the owner', () => {
    const wrapper = mountInlineMenu(PAGED);
    rows()[0]?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(wrapper.emitted('ask')?.[0]?.[0]).toBe('a');
    rows()[0]?.focus();
    find('[role="menu"]')?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true }),
    );
    expect(wrapper.emitted('rowkey')?.[0]).toEqual(['right', 'a']);
    rows()[0]?.click();
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['a']);
  });

  it('stays open after a trail that keeps it', () => {
    const wrapper = mountInlineMenu([
      {
        value: 'a',
        label: 'Один',
        icon: 'profile-sketch',
        trail: { value: 'copy:a', label: 'Дублювати', icon: 'duplicate', keep: true },
      },
    ]);
    (find('[data-menu-trail]') as HTMLElement | null)?.click();
    expect(wrapper.emitted('action')?.[0]?.[0]).toBe('copy:a');
    expect(wrapper.emitted('update:open')).toBeUndefined();
  });
});
