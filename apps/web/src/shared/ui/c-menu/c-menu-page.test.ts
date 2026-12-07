import { enableAutoUnmount, mount } from '@vue/test-utils';
import { h } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';

import CMenu from './index.vue';
import { until } from '../../../testing/until.ts';
import { findInBody as find, menuRows as rows } from './menu-harness.ts';

import type { MenuEntry } from './menu-model.ts';

enableAutoUnmount(afterEach);

afterEach(() => {
  document.body.replaceChildren();
});

const BACK: MenuEntry[] = [
  { value: 'back', label: 'Банер', icon: 'back', action: true, keep: true },
];

/** An inline menu with a page of two tab stops under its back row. */
function withPage(props: Record<string, unknown> = {}) {
  return mount(CMenu, {
    attachTo: document.body,
    props: { entries: BACK, inline: true, mode: 'action', stepBack: true, ...props },
    slots: {
      page: () => [
        h('input', { class: 'first', 'aria-label': 'Назва' }),
        h('button', { class: 'second', type: 'button' }, 'Дія'),
        h('button', { class: 'hidden', type: 'button', tabindex: -1 }, 'Не в черзі'),
        h('button', { class: 'off', type: 'button', disabled: true }, 'Вимкнена'),
      ],
    },
  });
}

/** The open menu's left edge, a custom property its placement sets (the CSSOM answers it, not the markup). */
const menuX = (): string | undefined =>
  (find('.c-menu') as HTMLElement | null)?.style.getPropertyValue('--menu-x');
const press = (target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key,
    code: key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
};

describe('a menu with a page slot', () => {
  it('keeps Tab and Shift+Tab inside: row, then the page’s stops, round the ends, skipping what is out of the tab order or disabled', () => {
    withPage();
    const back = rows().at(0) ?? find('.missing-back');
    if (!(back instanceof HTMLElement)) {
      throw new Error('no back row');
    }
    const first = find('.first') as HTMLElement;
    const second = find('.second') as HTMLElement;

    back.focus();
    expect(press(back, 'Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    press(first, 'Tab');
    expect(document.activeElement).toBe(second);
    press(second, 'Tab');
    expect(document.activeElement).toBe(back);
    press(back, 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(second);
  });

  it('keeps the menu open on Tab (it is no outside move)', async () => {
    const wrapper = withPage({ inline: false, open: true, anchor: document.body });
    await wrapper.vm.$nextTick();
    const second = find('.second') as HTMLElement;
    second.focus();
    press(second, 'Tab');
    expect(find('.c-menu__page')).not.toBeNull();
  });

  it('steps back on Esc from a control of the page, and leaves every other key to the control', () => {
    const wrapper = withPage();
    const second = find('.second') as HTMLElement;
    second.focus();
    expect(press(second, 'a').defaultPrevented).toBe(false);
    expect(wrapper.emitted('back')).toBeUndefined();
    expect(press(second, 'Escape').defaultPrevented).toBe(true);
    expect(wrapper.emitted('back')).toHaveLength(1);
  });

  it('does not jump to a row by a letter typed in the page', () => {
    withPage();
    const second = find('.second') as HTMLElement;
    second.focus();
    press(second, 'б');
    expect(document.activeElement).toBe(second);
  });
});

describe('a row that holds a name field', () => {
  const FIELD: MenuEntry[] = [
    {
      value: 'back',
      label: 'Банер',
      icon: 'back',
      action: true,
      keep: true,
      field: {
        label: 'Назва',
        maxlength: 24,
        check: 'Перейменувати',
        save: () => Promise.resolve(true),
      },
    },
  ];
  const firstRow = (): HTMLElement => {
    const row = rows().at(0);
    if (row === undefined) {
      throw new Error('no row');
    }
    return row;
  };
  const mountField = () =>
    mount(CMenu, {
      attachTo: document.body,
      props: { entries: FIELD, inline: true, mode: 'action', stepBack: true },
    });

  it('is pressed by its icon, never by a press on the field or beside it; Esc on an unchanged name presses it', () => {
    const wrapper = mountField();
    const row = firstRow();
    const input = row.querySelector('input');
    if (input === null) {
      throw new Error('no field');
    }
    input.click();
    row.click();
    expect(wrapper.emitted('action')).toBeUndefined();
    row.querySelector<HTMLElement>('.c-menu__slot')?.click();
    expect(wrapper.emitted('action')).toEqual([['back', { shift: false }]]);

    input.focus();
    press(input, 'Escape');
    expect(wrapper.emitted('action')).toHaveLength(2);
  });

  it('puts Tab through the field and then the page', () => {
    withPage({ entries: FIELD });
    const input = find('.c-menu .c-name-field input') as HTMLElement;
    const row = firstRow();
    row.focus();
    press(row, 'Tab');
    expect(document.activeElement).toBe(input);
    press(input, 'Tab');
    expect(document.activeElement).toBe(find('.first'));
  });

  it('focuses the field of a row by its value and selects the name', () => {
    const wrapper = mountField();
    (wrapper.vm as unknown as { focusField: (value: string) => void }).focusField('back');
    expect(document.activeElement).toBe(rows().at(0)?.querySelector('input'));
  });
});

describe('a menu with a page places itself again when the page comes and goes', () => {
  it('moves to fit the wider layout, as it does when it opens', async () => {
    const width = { value: 300 };
    const offset = vi
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(() => width.value);
    const anchor = document.createElement('div');
    anchor.getBoundingClientRect = () =>
      ({ left: 900, right: 1000, top: 40, bottom: 80, width: 100, height: 40 }) as DOMRect;
    document.body.append(anchor);
    const wrapper = withPage({ inline: false, open: true, anchor, align: 'end', stepBack: false });
    await until(() => {
      expect(menuX()).toBe('700px');
    });

    width.value = 500;
    await wrapper.setProps({ stepBack: true });
    await until(() => {
      expect(menuX()).toBe('500px');
    });
    offset.mockRestore();
  });
});
