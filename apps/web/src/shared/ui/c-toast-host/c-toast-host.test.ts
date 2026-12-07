import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CToastHost from './index.vue';
import { clearToasts, setToastAnchor, showToast } from './toasts.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(() => {
  clearToasts();
  setToastAnchor(null);
});

describe('c-toast-host', () => {
  it('draws the toasts and runs «Скасувати» of one that can be undone', async () => {
    const undo = vi.fn();
    const wrapper = mount(CToastHost);
    showToast({ mark: 'setting', text: 'In trash', undo, redo: vi.fn() });
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('In trash');
    await wrapper.get('.c-toast__undo').trigger('click');
    expect(undo).toHaveBeenCalledTimes(1);
    expect(wrapper.findAll('.c-toast')).toHaveLength(0);
  });

  it('draws the button beside «Скасувати» and runs it without undoing', async () => {
    const undo = vi.fn();
    const run = vi.fn();
    const wrapper = mount(CToastHost);
    showToast({
      mark: 'setting',
      text: 'Moved',
      undo,
      redo: vi.fn(),
      beside: { label: 'Show', run },
    });
    await wrapper.vm.$nextTick();

    expect(wrapper.get('[data-testid="toast-action"]').text()).toBe('Show');
    expect(wrapper.find('.c-toast__undo').exists()).toBe(true);
    await wrapper.get('.c-toast__action').trigger('click');
    expect([run.mock.calls.length, undo.mock.calls.length]).toEqual([1, 0]);
    expect(wrapper.findAll('.c-toast')).toHaveLength(0);
  });

  it('offers no undo on a toast without one', async () => {
    const wrapper = mount(CToastHost);
    showToast({ text: 'Збережено' });
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.c-toast__undo').exists()).toBe(false);
    expect(wrapper.find('.c-toast__close').exists()).toBe(false);
  });
});
