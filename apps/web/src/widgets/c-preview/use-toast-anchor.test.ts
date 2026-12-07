import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';

import { setToastAnchor, toastAnchor } from '../../shared/ui/index.ts';
import { useToastAnchor } from './use-toast-anchor.ts';

/** A dialog with a bar whose box is `bar` (happy-dom lays nothing out), and the viewer's state the anchor watches. */
function mountAnchor(bar: { left: number; width: number } | null, phone = false) {
  const box = ref<HTMLElement | null>(null);
  const state = ref(0);
  const onPhone = ref(phone);
  const element = document.createElement('div');
  if (bar !== null) {
    const barElement = document.createElement('div');
    barElement.setAttribute('class', 'c-image-stage__bar');
    barElement.getBoundingClientRect = () =>
      ({ left: bar.left, width: bar.width, right: bar.left + bar.width }) as DOMRect;
    element.append(barElement);
  }
  const wrapper = mount(
    defineComponent({
      setup() {
        useToastAnchor({ box, phone: onPhone, state: () => state.value });
        return () => h('div');
      },
    }),
  );
  return { wrapper, box, element, state, onPhone };
}

afterEach(() => {
  setToastAnchor(null);
});

describe('useToastAnchor', () => {
  it('centres the toasts on the bar’s axis while the viewer is open, and puts back what was set when it closes', async () => {
    setToastAnchor(111);
    const { wrapper, box, element } = mountAnchor({ left: 100, width: 400 });

    box.value = element;
    await nextTick();
    expect(toastAnchor.value).toBe(300);

    box.value = null;
    await nextTick();
    expect(toastAnchor.value).toBe(111);
    wrapper.unmount();
  });

  it('leaves the window’s centre where no bar shows: none drawn, an empty one, or the phone’s', async () => {
    const none = mountAnchor(null);
    none.box.value = none.element;
    await nextTick();
    expect(toastAnchor.value).toBeNull();
    none.wrapper.unmount();

    const empty = mountAnchor({ left: 100, width: 0 });
    empty.box.value = empty.element;
    await nextTick();
    expect(toastAnchor.value).toBeNull();
    empty.wrapper.unmount();

    const phone = mountAnchor({ left: 100, width: 400 }, true);
    phone.box.value = phone.element;
    await nextTick();
    expect(toastAnchor.value).toBeNull();
    phone.wrapper.unmount();
  });
});
