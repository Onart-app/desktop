import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import CSecretField from './index.vue';

const base = {
  label: 'Ключ',
  placeholder: 'немає',
  forgetLabel: 'Забути',
  showLabel: 'Показати',
  hideLabel: 'Сховати',
  testId: 'key',
};

describe('c-secret-field', () => {
  it('offers the forget × only while a key is stored and nothing is typed, and asks the owner to forget', async () => {
    const wrapper = mount(CSecretField, { props: { ...base, stored: true, modelValue: '' } });
    expect(wrapper.find('[data-testid="key-eye"]').exists()).toBe(false);
    await wrapper.get('[data-testid="key-drop"]').trigger('click');
    expect(wrapper.emitted('forget')).toHaveLength(1);

    await wrapper.setProps({ modelValue: 'abc' });
    expect(wrapper.find('[data-testid="key-drop"]').exists()).toBe(false);
  });

  it('offers no forget × while no key is stored, and the eye turns the typed characters into text and back', async () => {
    const wrapper = mount(CSecretField, {
      props: { ...base, stored: false, modelValue: 'abc', revealed: false },
    });
    expect(wrapper.find('[data-testid="key-drop"]').exists()).toBe(false);
    expect(wrapper.get('input').attributes('type')).toBe('password');

    await wrapper.get('[data-testid="key-eye"]').trigger('click');
    expect(wrapper.emitted('update:revealed')?.[0]).toEqual([true]);
    await wrapper.setProps({ revealed: true });
    expect(wrapper.get('input').attributes('type')).toBe('text');
  });
});
