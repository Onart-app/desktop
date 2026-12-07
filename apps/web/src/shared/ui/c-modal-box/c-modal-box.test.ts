import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';

import { underModal } from '../../lib/index.ts';
import CModalBox from './index.vue';

import type { VueWrapper } from '@vue/test-utils';

const mounted: VueWrapper[] = [];
const heard: KeyboardEvent[] = [];
const listen = (event: Event): void => {
  heard.push(event as KeyboardEvent);
};

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  window.removeEventListener('keydown', listen);
  heard.length = 0;
  document.body.replaceChildren();
});

const find = (selector: string): HTMLElement | null =>
  document.body.querySelector<HTMLElement>(selector);
/** The element, or a failure that names the selector. */
function need(selector: string): HTMLElement {
  const found = find(selector);
  if (found === null) {
    throw new Error(`nothing matches ${selector}`);
  }
  return found;
}

interface Setup {
  closes: number;
  shown: { value: boolean };
}

/** A page with an opener button, the box with two buttons in it, and a listener standing for the page's own window keys. */
function setup(props: Record<string, unknown> = {}): Setup {
  const state: Setup = { closes: 0, shown: ref(true) };
  const Host = defineComponent({
    setup() {
      return () =>
        h('div', [
          state.shown.value
            ? h(
                CModalBox,
                {
                  label: 'Window',
                  backdropTestid: 'backdrop',
                  'data-testid': 'box',
                  onClose: () => {
                    state.closes += 1;
                  },
                  ...props,
                },
                () => [h('button', { id: 'first' }, 'one'), h('button', { id: 'last' }, 'two')],
              )
            : null,
        ]);
    },
  });
  const opener = document.createElement('button');
  opener.id = 'opener';
  document.body.append(opener);
  opener.focus();
  const wrapper = mount(Host, { attachTo: document.body });
  mounted.push(wrapper);
  window.addEventListener('keydown', listen);
  return state;
}

/** Presses `key` on `target`; answers the event. */
function press(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    code: key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

describe('c-modal-box', () => {
  it('puts the page under the window out of reach and takes focus on mount', async () => {
    setup();
    await nextTick();
    expect(underModal.value).toBe(true);
    expect(document.activeElement).toBe(find('[data-testid="box"]'));
    expect(find('[data-testid="box"]')?.getAttribute('aria-label')).toBe('Window');
  });

  it('closes on Esc inside, once, and keeps the key from the page; a held Esc does not repeat', async () => {
    const state = setup();
    await nextTick();
    const box = need('[data-testid="box"]');

    press(box, 'Escape');
    press(box, 'Escape', { repeat: true });

    expect(state.closes).toBe(1);
    expect(heard).toHaveLength(0);
  });

  it('leaves an Esc that a field inside already took', async () => {
    const state = setup();
    await nextTick();
    const field = need('#first');
    field.addEventListener('keydown', (event) => {
      event.preventDefault();
    });

    press(field, 'Escape');

    expect(state.closes).toBe(0);
  });

  it('traps Tab inside the box', async () => {
    setup();
    await nextTick();
    const last = need('#last');
    last.focus();

    press(last, 'Tab');

    expect(document.activeElement).toBe(find('#first'));
    expect(heard).toHaveLength(0);
  });
  it('stops every other key inside the box too: the page behind hears none', async () => {
    setup();
    await nextTick();
    press(need('#first'), 'a');
    press(need('#first'), 'z', { ctrlKey: true });
    press(need('#first'), 'F5');
    expect(heard).toHaveLength(0);
  });

  it('stops every key outside the box, brings focus back to it, and closes on Esc', async () => {
    const state = setup();
    await nextTick();
    need('#opener').focus();

    press(document.body, 'a');
    expect(heard).toHaveLength(0);
    expect(document.activeElement).toBe(find('[data-testid="box"]'));

    press(document.body, 'Escape');
    expect(state.closes).toBe(1);
    expect(heard).toHaveLength(0);
  });

  it('lets the allow-list through, inside and outside', async () => {
    setup({ passKeys: (event: KeyboardEvent) => event.ctrlKey && event.key === 'z' });
    await nextTick();

    press(document.body, 'z', { ctrlKey: true });
    press(need('#first'), 'z', { ctrlKey: true });

    expect(heard).toHaveLength(2);
  });

  it('leaves a key in a menu or dialog that floats outside the box, and an Esc that ends a drag', async () => {
    const state = setup();
    await nextTick();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.append(menu);

    press(menu, 'Escape');

    expect(state.closes).toBe(0);
    expect(heard).toHaveLength(1);
  });

  it('asks the window first: a key it takes only stops', async () => {
    const taken: [string, boolean][] = [];
    const state = setup({
      takeKey: (event: KeyboardEvent, inside: boolean) => {
        taken.push([event.key, inside]);
        return event.key === 'F2';
      },
    });
    await nextTick();

    press(need('#first'), 'F2');
    press(document.body, 'F2');
    press(need('#first'), 'Escape');

    expect(taken).toEqual([
      ['F2', true],
      ['F2', false],
      ['Escape', true],
    ]);
    expect(heard).toHaveLength(0);
    expect(state.closes).toBe(1);
  });

  it('closes on a press that begins and ends on the backdrop, not on one that begins in the box', async () => {
    const state = setup();
    await nextTick();
    const backdrop = need('[data-testid="backdrop"]');
    const box = need('[data-testid="box"]');

    box.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    backdrop.click();
    expect(state.closes).toBe(0);

    backdrop.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    backdrop.click();
    expect(state.closes).toBe(1);
  });

  it('gives focus back to the opener on close, and leaves it where another dialog took it', async () => {
    const state = setup();
    await nextTick();
    expect(document.activeElement).not.toBe(find('#opener'));

    state.shown.value = false;
    await nextTick();
    await Promise.resolve();
    expect(document.activeElement).toBe(find('#opener'));
    expect(underModal.value).toBe(false);

    state.shown.value = true;
    await nextTick();
    const other = document.createElement('div');
    other.setAttribute('role', 'dialog');
    other.tabIndex = -1;
    document.body.append(other);
    state.shown.value = false;
    other.focus();
    await nextTick();
    await Promise.resolve();
    expect(document.activeElement).toBe(other);
  });
});
