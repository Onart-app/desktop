import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import CHubAction from './index.vue';

afterEach(() => {
  vi.useRealTimers();
});

describe('c-hub-action: a press right after the icon changed', () => {
  it('drops the second click of a double-click that lands on ×, and takes a later one', async () => {
    vi.useFakeTimers();
    const wrapper = mount(CHubAction, {
      props: { testPrefix: 'llm', action: 'download', label: 'Завантажити' },
    });
    await wrapper.get('[data-testid="llm-download"]').trigger('click');
    expect(wrapper.emitted('download')).toHaveLength(1);

    await wrapper.setProps({ action: 'cancel', label: 'Зупинити' });
    await wrapper.get('[data-testid="llm-cancel"]').trigger('click');
    expect(wrapper.emitted('cancel')).toBeUndefined();

    vi.advanceTimersByTime(500);
    await wrapper.get('[data-testid="llm-cancel"]').trigger('click');
    expect(wrapper.emitted('cancel')).toHaveLength(1);
  });
});
