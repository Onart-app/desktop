import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import CButton from './index.vue';

describe('c-button', () => {
  it('shakes while asked to and says when the shake is over', async () => {
    const wrapper = mount(CButton, { props: { shake: true } });
    await wrapper.trigger('animationend');
    expect(wrapper.emitted('shake-end')).toHaveLength(1);
  });

  it('does not click while disabled', async () => {
    const wrapper = mount(CButton, { attrs: { disabled: true } });
    await wrapper.trigger('click');
    expect(wrapper.emitted('click')).toBeUndefined();
  });
});
