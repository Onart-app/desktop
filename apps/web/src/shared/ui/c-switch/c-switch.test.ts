import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import CSwitch from './index.vue';

describe('c-switch', () => {
  it('toggles on a click, which is also what Space and Enter send to a button', async () => {
    const wrapper = mount(CSwitch, { props: { modelValue: false } });
    await wrapper.trigger('click');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([true]);
    await wrapper.setProps({ modelValue: true });
    await wrapper.trigger('click');
    expect(wrapper.emitted('update:modelValue')?.[1]).toEqual([false]);
  });

  it('changes nothing on a press while it is disabled', async () => {
    const wrapper = mount(CSwitch, { props: { modelValue: false, disabled: true, reason: 'why' } });
    await wrapper.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  });
});
