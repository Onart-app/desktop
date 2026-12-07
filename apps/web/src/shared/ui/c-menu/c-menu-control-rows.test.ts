import { afterEach, describe, expect, it, vi } from 'vitest';

import { findInBody, menuRows, mountInlineMenu } from './menu-harness.ts';

import type { MenuEntry } from './menu-model.ts';
import { typedKeys } from '../../../testing/typed-keys.ts';

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

/** A plain pick row the control rows stand beside. */
const QWEN: MenuEntry = { value: 'qwen', label: 'Qwen' };

describe('c-menu slider row', () => {
  const SLIDER: MenuEntry = {
    value: 'size',
    label: 'Row height',
    slider: { current: 200, min: 120, max: 720, step: 8 },
  };

  it('is a row of the keyboard walk and steps with ← → without closing the menu', () => {
    const wrapper = mountInlineMenu([QWEN, 'sep', SLIDER], { mode: 'multi' });
    const row = findInBody('[data-menu-value="size"]') as HTMLElement;
    expect(menuRows()).toContain(row);
    // the compact slider draws no word: the label is its accessible name
    expect(row.getAttribute('aria-label')).toBe('Row height');
    row.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true }),
    );
    expect(wrapper.emitted('slide')?.[0]).toEqual(['size', 208]);
    row.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowLeft',
        code: 'ArrowLeft',
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(wrapper.emitted('slide')?.[1]).toEqual(['size', 120]);
    expect(wrapper.emitted('update:open')).toBeUndefined();
  });

  it('takes Home / End and ← → as its own: one key does one thing (the focus stays, no rowkey)', () => {
    const wrapper = mountInlineMenu([QWEN, 'sep', SLIDER], { mode: 'multi' });
    const row = findInBody('[data-menu-value="size"]') as HTMLElement;
    row.focus();
    // a real key press is cancelable: the row's `preventDefault` is what the menu reads
    const press = (key: string): void => {
      row.dispatchEvent(
        new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }),
      );
    };
    press('Home');
    expect(wrapper.emitted('slide')?.[0]).toEqual(['size', 120]);
    press('End');
    expect(wrapper.emitted('slide')?.[1]).toEqual(['size', 720]);
    press('ArrowLeft');
    expect(document.activeElement).toBe(row);
    expect(wrapper.emitted('rowkey')).toBeUndefined();
  });
});

describe('c-menu shifted row', () => {
  const TRASH: MenuEntry[] = [
    {
      value: 'delete',
      label: 'To trash',
      icon: 'trash',
      kbd: typedKeys('Del'),
      shifted: { label: 'Delete for good', kbd: typedKeys('Shift+Del'), danger: true },
    },
  ];
  const label = (): string | undefined => findInBody('.c-menu__label')?.textContent.trim();
  const shiftKey = (type: 'keydown' | 'keyup', held: boolean): void => {
    window.dispatchEvent(new KeyboardEvent(type, { key: 'Shift', shiftKey: held, bubbles: true }));
  };

  it('reads as its other form, in red, while Shift is held, and as itself again when it is let go', async () => {
    const menu = mountInlineMenu(TRASH, { mode: 'action' });
    expect(label()).toBe('To trash');
    shiftKey('keydown', true);
    await menu.vm.$nextTick();
    expect(label()).toBe('Delete for good');
    expect(menuRows()[0]?.querySelectorAll('.c-menu__kbd').length).toBeGreaterThan(0);
    shiftKey('keyup', false);
    await menu.vm.$nextTick();
    expect(label()).toBe('To trash');
    menu.unmount();
  });

  it('knows a Shift held before it opened', () => {
    shiftKey('keydown', true);
    const menu = mountInlineMenu(
      [
        {
          value: 'delete',
          label: 'To trash',
          icon: 'trash',
          kbd: typedKeys('Del'),
          shifted: { label: 'Delete for good', icon: 'delete-forever', danger: true },
        },
      ],
      { mode: 'action' },
    );
    expect(label()).toBe('Delete for good');
    // the other form has no keycaps of its own: the row's own «Del» does not stay on it
    expect(menuRows()[0]?.querySelectorAll('.c-menu__kbd')).toHaveLength(0);
    shiftKey('keyup', false);
    menu.unmount();
  });

  it('never reports Shift on a row that has no other form', async () => {
    const menu = mountInlineMenu([{ value: 'plain', label: 'To trash', icon: 'trash' }], {
      mode: 'action',
    });
    shiftKey('keydown', true);
    await menu.vm.$nextTick();
    menuRows()[0]?.click();
    expect(menu.emitted('action')).toEqual([['plain', { shift: false }]]);
    shiftKey('keyup', false);
    menu.unmount();
  });

  it('reports whether Shift was held in the pick', async () => {
    const menu = mountInlineMenu(TRASH, { mode: 'action' });
    menuRows()[0]?.click();
    menuRows()[0]?.dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true }));
    await menu.vm.$nextTick();
    expect(menu.emitted('action')).toEqual([
      ['delete', { shift: false }],
      ['delete', { shift: true }],
    ]);
    menu.unmount();
  });
});
