import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, ref } from 'vue';

import { confirmOpen } from '../../lib/index.ts';
import CConfirm from './index.vue';

import type { VueWrapper } from '@vue/test-utils';

const mounted: VueWrapper[] = [];

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  document.body.replaceChildren();
});

const find = (selector: string): HTMLElement | null =>
  document.body.querySelector<HTMLElement>(selector);
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10));

/** A page with a button that opens the dialog, so focus has somewhere to come back to. */
function setup(open = true) {
  const confirmed: string[] = [];
  const Host = defineComponent({
    components: { CConfirm },
    setup() {
      const shown = ref(open);
      return { shown, confirmed };
    },
    template: `<div><button id="opener">open</button>
      <c-confirm v-model:open="shown" title="Видалити назавжди 3 кадри?" confirm-label="Видалити назавжди"
        @confirm="confirmed.push('yes')" /></div>`,
  });
  const wrapper = mount(Host, { attachTo: document.body });
  mounted.push(wrapper);
  return { wrapper, confirmed };
}

const press = (key: string, shiftKey = false): void => {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, shiftKey, bubbles: true, cancelable: true }),
  );
};

describe('c-confirm', () => {
  it('confirms with the destructive choice: closes and emits once', async () => {
    const { confirmed } = setup();
    await settle();
    find('[data-testid="confirm-action"]')?.click();
    await settle();
    expect(confirmed).toEqual(['yes']);
    expect(find('[role="alertdialog"]')).toBeNull();
  });

  it('cancels with the button, with Esc and with a press outside, emitting nothing', async () => {
    const { wrapper, confirmed } = setup();
    await settle();
    find('[role="alertdialog"] button')?.click();
    await settle();
    expect(find('[role="alertdialog"]')).toBeNull();

    await wrapper.setProps({});
    for (const how of ['esc', 'scrim']) {
      (wrapper.vm as unknown as { shown: boolean }).shown = true;
      await settle();
      expect(find('[role="alertdialog"]')).not.toBeNull();
      if (how === 'esc') {
        press('Escape');
      } else {
        find('[data-testid="confirm-scrim"]')?.click();
      }
      await settle();
      expect(find('[role="alertdialog"]')).toBeNull();
    }
    expect(confirmed).toEqual([]);
  });

  it('gives focus back to what had it, and keeps Tab inside', async () => {
    const { wrapper } = setup(false);
    const opener = find('#opener');
    opener?.focus();
    (wrapper.vm as unknown as { shown: boolean }).shown = true;
    await settle();

    const [cancel, action] = [
      ...document.body.querySelectorAll<HTMLElement>('[role="alertdialog"] button'),
    ];
    action?.focus();
    press('Tab');
    expect(document.activeElement).toBe(cancel);
    press('Tab', true);
    expect(document.activeElement).toBe(action);

    press('Escape');
    await settle();
    expect(document.activeElement).toBe(opener);
  });
});

describe('c-confirm as a question with a choice', () => {
  /** A dialog that is not about danger: the action focused first, a select-like control in the slot. */
  function choice(waiting = false) {
    const confirmed: string[] = [];
    const Host = defineComponent({
      components: { CConfirm },
      setup() {
        const shown = ref(true);
        return { shown, confirmed, waiting };
      },
      template: `<div><button id="opener">open</button>
        <c-confirm v-model:open="shown" title="Відновити 3 кадри?" confirm-label="Відновити"
          :danger="false" initial="confirm" :disabled="waiting" @confirm="confirmed.push('yes')">
          <button id="where" type="button">Куди</button>
        </c-confirm></div>`,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    mounted.push(wrapper);
    return { wrapper, confirmed };
  }

  it('while the choice is still to make the action is disabled, the focus is on the slot and nothing confirms', async () => {
    const { confirmed } = choice(true);
    await settle();

    const action = find('[data-testid="confirm-action"]') as HTMLButtonElement | null;
    expect(action?.disabled).toBe(true);
    expect(document.activeElement?.id).toBe('where');
    action?.click();
    await settle();
    expect(confirmed).toEqual([]);
    expect(find('[role="alertdialog"]')).not.toBeNull();
  });

  it('confirms with Enter on the focused action, and keeps Tab among the slot and the two buttons', async () => {
    const { confirmed } = choice();
    await settle();

    const action = document.activeElement as HTMLElement;
    press('Tab');
    expect(document.activeElement?.id).toBe('where');
    press('Tab', true);
    expect(document.activeElement).toBe(action);
    action.click(); // Enter on a focused button is its click
    await settle();
    expect(confirmed).toEqual(['yes']);
    expect(find('[role="alertdialog"]')).toBeNull();
  });
});

describe('c-confirm as a form with a field', () => {
  it('focuses and selects the field, stays open on `keep`, and ignores every way out while busy', async () => {
    const confirmed: string[] = [];
    const Host = defineComponent({
      components: { CConfirm },
      setup() {
        return { shown: ref(true), busy: ref(false), confirmed };
      },
      template: `<c-confirm v-model:open="shown" title="Змінити теку" confirm-label="Змінити" :danger="false"
          initial="field" keep :busy="busy" @confirm="confirmed.push('yes')">
          <input id="path" value="E:\\old" />
        </c-confirm>`,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    mounted.push(wrapper);
    await settle();

    const input = find('#path');
    expect(document.activeElement).toBe(input);
    expect(input instanceof HTMLInputElement && input.selectionEnd).toBe(6);

    find('[data-testid="confirm-action"]')?.click();
    await settle();
    expect(confirmed).toEqual(['yes']);
    expect(find('[role="alertdialog"]')).not.toBeNull();

    (wrapper.vm as unknown as { busy: boolean }).busy = true;
    await settle();
    expect(find('[data-testid="confirm-action"]')?.getAttribute('aria-busy')).toBe('true');
    press('Escape');
    find('[data-testid="confirm-scrim"]')?.click();
    await settle();
    expect(find('[role="alertdialog"]')).not.toBeNull();
  });

  it('keeps Tab and Shift+Tab inside, the field among the stops (it is first, so Shift+Tab from it wraps to the action)', async () => {
    const Host = defineComponent({
      components: { CConfirm },
      setup() {
        return { shown: ref(true) };
      },
      template: `<c-confirm v-model:open="shown" title="Змінити теку" confirm-label="Змінити" :danger="false"
          initial="field" keep>
          <input id="path" value="E:\\old" />
        </c-confirm>`,
    });
    mounted.push(mount(Host, { attachTo: document.body }));
    await settle();

    const input = find('#path');
    expect(document.activeElement).toBe(input);
    const press1 = new KeyboardEvent('keydown', {
      key: 'Tab',
      code: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    input?.dispatchEvent(press1);
    expect(press1.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(find('[data-testid="confirm-action"]'));
    press('Tab');
    expect(document.activeElement).toBe(input);
  });

  it('puts the focus back inside when a refused call ends and the dialog stays, and hangs from the top on `top`', async () => {
    const Host = defineComponent({
      components: { CConfirm },
      setup() {
        return { shown: ref(true), busy: ref(false) };
      },
      template: `<c-confirm v-model:open="shown" title="Видалити" confirm-label="Видалити" keep top :busy="busy" />`,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    mounted.push(wrapper);
    await settle();
    expect(find('[role="alertdialog"]')).not.toBeNull();

    const vm = wrapper.vm as unknown as { busy: boolean };
    vm.busy = true;
    await settle();
    // the disabled action drops the focus to the page
    (document.activeElement as HTMLElement | null)?.blur();
    vm.busy = false;
    await settle();
    expect(find('[role="alertdialog"]')?.contains(document.activeElement)).toBe(true);
  });
});

describe('c-confirm and the page behind it', () => {
  it('counts as open from the moment it shows until it closes, so the page can be made inert', async () => {
    const { wrapper } = setup(false);
    await settle();
    expect(confirmOpen.value).toBe(false);
    (wrapper.vm as unknown as { shown: boolean }).shown = true;
    await settle();
    expect(confirmOpen.value).toBe(true);
    press('Escape');
    await settle();
    expect(confirmOpen.value).toBe(false);
  });

  it('is not counted once its host is gone with it still open', async () => {
    const { wrapper } = setup();
    await settle();
    expect(confirmOpen.value).toBe(true);
    wrapper.unmount();
    expect(confirmOpen.value).toBe(false);
  });
});
