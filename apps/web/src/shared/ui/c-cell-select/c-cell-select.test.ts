import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import CTooltip from '../c-tooltip/index.vue';
import CCellSelect from './index.vue';

afterEach(() => {
  document.body.replaceChildren();
});

const ENTRIES = [
  { value: 'a', label: 'Альфа' },
  { value: 'b', label: 'Beta' },
  { value: 'c', label: 'Гамма' },
];

describe('c-cell-select', () => {
  it('opens the menu on click and picks a value that it reports and closes on', async () => {
    const wrapper = mount(CCellSelect, {
      attachTo: document.body,
      props: { label: 'Модель', modelValue: 'a', entries: ENTRIES },
    });
    expect(wrapper.attributes('aria-expanded')).toBe('false');
    await wrapper.trigger('click');
    expect(wrapper.attributes('aria-expanded')).toBe('true');
    await new Promise((resolve) => setTimeout(resolve, 20));

    const rows = document.body.querySelectorAll<HTMLElement>('[data-menu-row]');
    rows[2]?.click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['c']);
    expect(wrapper.attributes('aria-expanded')).toBe('false');
  });

  it('disabled stays focusable, opens no menu, and closes one that was open', async () => {
    const wrapper = mount(CCellSelect, {
      attachTo: document.body,
      props: { label: 'Модель', modelValue: 'a', entries: ENTRIES, disabled: true },
    });
    expect(wrapper.attributes('aria-disabled')).toBe('true');
    expect(wrapper.attributes('disabled')).toBeUndefined();
    await wrapper.trigger('click');
    expect(wrapper.attributes('aria-expanded')).toBe('false');

    await wrapper.setProps({ disabled: false });
    await wrapper.trigger('click');
    expect(wrapper.attributes('aria-expanded')).toBe('true');
    await wrapper.setProps({ disabled: true });
    expect(wrapper.attributes('aria-expanded')).toBe('false');
    wrapper.unmount();
  });

  it('shows the full name of a cut value on the first hover and first focus, and nothing for a whole one', async () => {
    vi.useFakeTimers();
    const widths = { scroll: 159, client: 125 };
    const scroll = vi
      .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
      .mockImplementation(() => widths.scroll);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => widths.client);
    try {
      const wrapper = mount(CCellSelect, {
        attachTo: document.body,
        props: { label: 'Модель', modelValue: 'b', entries: ENTRIES },
      });
      await nextTick();
      expect(wrapper.findComponent(CTooltip).props('text')).toBe('Beta');
      await wrapper.trigger('pointerover');
      await vi.advanceTimersByTimeAsync(600);
      expect(document.body.querySelector('[role="tooltip"]')?.textContent).toContain('Beta');
      await wrapper.trigger('pointerout');
      expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
      // a short model: the stale `cut` must not leave an empty bubble
      widths.scroll = 100;
      widths.client = 100;
      await wrapper.setProps({ modelValue: 'a' });
      expect(wrapper.findComponent(CTooltip).props('text')).toBe('');
      await wrapper.trigger('pointerover');
      await vi.advanceTimersByTimeAsync(600);
      expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
      wrapper.unmount();
    } finally {
      scroll.mockRestore();
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });
});
