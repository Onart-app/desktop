import { enableAutoUnmount, mount } from '@vue/test-utils';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  findInBody as find,
  menuRows as rows,
  mountInlineMenu,
  pressMenuKey as pressKey,
} from './menu-harness.ts';
import { LONG_PRESS_MS } from '../../lib/index.ts';
import CMenu from './index.vue';

import type { MenuEntry } from './menu-model.ts';
import type { VueWrapper } from '@vue/test-utils';
import { typedKeys } from '../../../testing/typed-keys.ts';

enableAutoUnmount(afterEach);

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const ENTRIES: MenuEntry[] = [
  { head: 'Локальні' },
  { value: 'qwen', label: 'Qwen', meta: ['12GB', 'fp8'] },
  { value: 'flux', label: 'FLUX', kbd: typedKeys('Ctrl+1') },
  'sep',
  { value: 'open', label: 'Відкрити теку', icon: 'folder-open', action: true },
  { value: 'del', label: 'Видалити', icon: 'trash', danger: true, action: true },
];

function inline(props: Record<string, unknown> = {}): VueWrapper {
  return mountInlineMenu(ENTRIES, props);
}

describe('c-menu rows with a trail button', () => {
  const trailed: MenuEntry[] = [
    { value: 'a', label: 'Перший', action: true },
    {
      value: 'live',
      label: 'Сеанс',
      action: true,
      trail: { value: 'end', label: 'Завершити сеанс', icon: 'trash' },
    },
    { value: 'z', label: 'Останній', action: true },
  ];

  it('reaches the button with →, goes back with ←, steps on from it with ↓, and presses it with a click', () => {
    const wrapper = inline({ mode: 'action', entries: trailed });
    rows()[1]?.focus();
    pressKey('ArrowRight');
    const trail = find('[data-menu-trail]');
    expect(document.activeElement).toBe(trail);

    pressKey('ArrowLeft');
    expect(document.activeElement).toBe(rows()[1]);

    pressKey('ArrowRight');
    pressKey('ArrowDown');
    expect(document.activeElement).toBe(rows()[2]);

    (trail as HTMLElement).click();
    expect(wrapper.emitted('action')?.[0]).toEqual(['end', { shift: false }]);
  });

  it('leaves → alone on a row without a button', () => {
    inline({ mode: 'action', entries: trailed });
    rows()[0]?.focus();
    pressKey('ArrowRight');
    expect(document.activeElement).toBe(rows()[0]);
  });
});

describe('c-menu inline list', () => {
  it('picks a value in single mode and a toggle in multi mode', async () => {
    const single = inline({ modelValue: 'qwen', open: true });
    rows()[1]?.click();
    expect(single.emitted('update:modelValue')?.[0]).toEqual(['flux']);
    single.unmount();

    const multi = inline({ mode: 'multi', modelValue: ['qwen'] });
    rows()[1]?.click();
    expect(multi.emitted('update:modelValue')?.[0]).toEqual([['qwen', 'flux']]);
    await multi.setProps({ modelValue: ['qwen', 'flux'] });
    rows()[0]?.click();
    expect(multi.emitted('update:modelValue')?.[1]).toEqual([['flux']]);
  });

  it('emits action for action rows, and never shows a check on them', () => {
    const wrapper = inline({ mode: 'action' });
    rows()[0]?.click();
    expect(wrapper.emitted('action')?.[0]).toEqual(['qwen', { shift: false }]);
    expect(rows()[0]?.getAttribute('aria-checked')).toBeNull();
  });

  it('moves the highlight with the arrows, wrapping, and jumps with typed letters', () => {
    inline();
    const [qwen, flux, , del] = rows();
    qwen?.focus();
    pressKey('ArrowDown');
    expect(document.activeElement).toBe(flux);
    pressKey('ArrowUp');
    pressKey('ArrowUp');
    expect(document.activeElement).toBe(del);
    pressKey('f');
    expect(document.activeElement).toBe(flux);
  });
});

describe('c-menu floating', () => {
  it('renders into the body only while open, opens on the chosen row and closes on Esc', async () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const wrapper = mount(CMenu, {
      attachTo: document.body,
      props: { entries: ENTRIES, anchor, open: false, modelValue: 'flux' },
    });
    expect(document.body.querySelector('.c-menu')).toBeNull();

    await wrapper.setProps({ open: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.body.querySelector('.c-menu')).not.toBeNull();
    expect(document.activeElement?.textContent).toContain('FLUX');

    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('steps back on Esc in a step-back list instead of closing, and closes at the top', async () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const wrapper = mount(CMenu, {
      attachTo: document.body,
      props: { entries: ENTRIES, anchor, open: true, stepBack: true },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    pressKey('Escape');
    expect(wrapper.emitted('back')).toHaveLength(1);
    expect(wrapper.emitted('update:open')).toBeUndefined();
    await wrapper.setProps({ stepBack: false });
    pressKey('Escape');
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('does not close on a press on a control its keep selector names, and closes on another', async () => {
    const anchor = document.createElement('button');
    const undo = document.createElement('button');
    undo.setAttribute('class', 'c-toast__undo');
    document.body.append(anchor, undo);
    const wrapper = mount(CMenu, {
      attachTo: document.body,
      props: { entries: ENTRIES, anchor, open: true, keep: '.c-toast__undo' },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    undo.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')).toBeUndefined();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('closes on a press outside, but not on its own anchor', async () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const wrapper = mount(CMenu, {
      attachTo: document.body,
      props: { entries: ENTRIES, anchor, open: true },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    anchor.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')).toBeUndefined();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('survives a window resize, and closes only when the width crosses the phone breakpoint', async () => {
    const stubPhone = (matches: boolean): void => {
      vi.stubGlobal('matchMedia', () => ({ matches }));
    };
    stubPhone(false);
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const wrapper = mount(CMenu, {
      attachTo: document.body,
      props: { entries: ENTRIES, anchor, open: true },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    window.dispatchEvent(new Event('resize'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(wrapper.emitted('update:open')).toBeUndefined();
    expect(document.body.querySelector('.c-menu')).not.toBeNull();

    stubPhone(true);
    window.dispatchEvent(new Event('resize'));
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('keeps an open phone sheet through a resize that stays on the phone', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const wrapper = mount(CMenu, {
      attachTo: document.body,
      props: { entries: ENTRIES, anchor, open: true },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.body.querySelector('.c-menu_sheet')).not.toBeNull();

    window.dispatchEvent(new Event('resize'));
    expect(wrapper.emitted('update:open')).toBeUndefined();
  });
});

describe('c-menu disabled rows', () => {
  const entries: MenuEntry[] = [
    {
      value: 'one',
      label: 'Коментар…',
      icon: 'comment',
      disabled: true,
      meta: 'Лише для одного кадру',
    },
    { value: 'two', label: 'У кошик', icon: 'trash' },
  ];

  it('picks nothing on a disabled row, and still picks the others', () => {
    const wrapper = inline({ entries, mode: 'action' });
    rows()[0]?.click();
    expect(wrapper.emitted('action')).toBeUndefined();
    rows()[1]?.click();
    expect(wrapper.emitted('action')).toEqual([['two', { shift: false }]]);
  });
});

describe('c-menu library rows', () => {
  const LIBRARY: MenuEntry[] = [
    { value: 'save', label: 'Зберегти', keep: true, disabled: true },
    { value: 'folder', label: 'brand', keep: true },
    'sep',
    { value: 'item:1', label: 'Minimal', hint: 'чисті лінії', more: true },
    { value: 'item:2', label: 'Золота година', more: true, pulse: true },
  ];

  it('leaves the menu open on a keep row and still reports the pick', () => {
    const wrapper = inline({ entries: LIBRARY, mode: 'action', open: true });
    rows()[1]?.click();
    expect(wrapper.emitted('action')).toEqual([['folder', { shift: false }]]);
    expect(wrapper.emitted('update:open')).toBeUndefined();
    rows()[2]?.click();
    expect(wrapper.emitted('action')?.[1]).toEqual(['item:1', { shift: false }]);
    expect(wrapper.emitted('update:open')?.[0]).toEqual([false]);
  });

  it('a finger’s long press on a row with actions asks for them and shows no hint', async () => {
    vi.useFakeTimers();
    const wrapper = inline({ entries: LIBRARY, mode: 'action' });
    await wrapper.vm.$nextTick();
    rows()[2]?.dispatchEvent(
      new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }),
    );
    vi.advanceTimersByTime(LONG_PRESS_MS);
    await wrapper.vm.$nextTick();
    vi.useRealTimers();
    expect(wrapper.emitted('ask')?.[0]?.[0]).toBe('item:1');
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('asks for a row’s actions by right click, the ‘more’ button, and hands F2 / Del / → / ← to the owner', () => {
    const wrapper = inline({ entries: LIBRARY, mode: 'action' });
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 30,
      clientY: 12,
    });
    rows()[2]?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(wrapper.emitted('ask')?.[0]).toEqual(['item:1', { x: 30, y: 12 }, false]);
    // a second right click is its own request (Esc, then a right click)
    rows()[2]?.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 31, clientY: 12 }),
    );
    expect(wrapper.emitted('ask')).toHaveLength(2);

    rows()[3]?.querySelector<HTMLElement>('.c-menu__more')?.click();
    expect(wrapper.emitted('ask')?.[2]?.[0]).toBe('item:2');
    expect(wrapper.emitted('action')).toBeUndefined();

    rows()[2]?.focus();
    for (const key of ['F2', 'Delete', 'ArrowRight']) {
      pressKey(key);
    }
    expect(wrapper.emitted('rowkey')).toEqual([
      ['generate.chip-rename', 'item:1'],
      ['generate.chip-remove', 'item:1'],
      ['right', 'item:1'],
    ]);
    // F2 on a row without actions of its own is nobody’s
    rows()[1]?.focus();
    pressKey('F2');
    expect(wrapper.emitted('rowkey')).toHaveLength(3);
  });

  it('presses a row with actions of its own with Enter and Space, as a button', () => {
    const wrapper = inline({ entries: LIBRARY, mode: 'action' });
    rows()[2]?.focus();
    pressKey('Enter');
    pressKey(' ');
    expect(wrapper.emitted('action')).toEqual([
      ['item:1', { shift: false }],
      ['item:1', { shift: false }],
    ]);
  });

  it('focuses the first row that can act on open, and a row by value', () => {
    const wrapper = mount(CMenu, {
      attachTo: document.body,
      props: { entries: LIBRARY, mode: 'action', inline: true },
    });
    const menu = wrapper.getComponent(CMenu);
    menu.vm.focusInitial();
    expect(document.activeElement?.getAttribute('data-menu-value')).toBe('folder');
    menu.vm.focusRow('item:2');
    expect(document.activeElement?.getAttribute('data-menu-value')).toBe('item:2');
  });

  it('draws an editing row as a name field: Enter or Esc end it, the typed name goes to the owner', async () => {
    const wrapper = inline({
      entries: [{ value: 'item:1', label: 'Minimal', more: true, editing: true, maxlength: 24 }],
      mode: 'action',
    });
    const input = document.body.querySelector<HTMLInputElement>('.c-name-field__input');
    expect(input?.value).toBe('Minimal');
    expect(input?.maxLength).toBe(24);
    expect(document.body.querySelector('.c-menu__more')).toBeNull();
    if (input === null) {
      throw new Error('no field');
    }
    input.value = 'Mini';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(wrapper.emitted('rename')).toEqual([['item:1', 'Mini']]);
    expect(wrapper.emitted('rename-end')).toEqual([['item:1']]);
  });
});

describe('c-menu row of a server model', () => {
  it('wears the provider’s logo file in the icon slot, not an initial', () => {
    mountInlineMenu([{ value: 'fal-flux', label: 'FLUX.1 [dev]', provider: 'fal' }]);
    expect(
      find('[data-menu-value="fal-flux"] [data-provider="fal"]')?.getAttribute('data-drawn'),
    ).toBe('file');
  });
});
