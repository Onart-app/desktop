import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import CChip from './index.vue';

describe('c-chip', () => {
  it('removes an attached chip with its always-visible ×', async () => {
    const wrapper = mount(CChip, { props: { label: 'Реф', variant: 'attached' } });
    await wrapper.get('.c-chip__remove').trigger('click');
    expect(wrapper.emitted('remove')).toHaveLength(1);
  });

  it('removes an attached chip with Delete only, not Backspace; a plain chip never', async () => {
    const wrapper = mount(CChip, { props: { label: 'Реф', variant: 'attached', thumb: 'data:,' } });
    await wrapper.get('.c-chip__body').trigger('keydown', { key: 'Delete', code: 'Delete' });
    await wrapper.get('.c-chip__body').trigger('keydown', { key: 'Backspace', code: 'Backspace' });
    expect(wrapper.emitted('remove')).toHaveLength(1);
    const plain = mount(CChip, { props: { label: 'Ink' } });
    await plain.get('.c-chip__body').trigger('keydown', { key: 'Delete', code: 'Delete' });
    expect(plain.emitted('remove')).toBeUndefined();
    expect(wrapper.find('img').exists()).toBe(true);
    expect(wrapper.find('.c-chip__remove').exists()).toBe(true);
  });

  it('types a new meta in place when meta-editable: press, type, Enter', async () => {
    const wrapper = mount(CChip, {
      props: { label: 'soft-clay', variant: 'attached', meta: '1', metaEditable: true },
    });
    await wrapper.get('.c-chip__body').trigger('click');
    const input = wrapper.get<HTMLInputElement>('.c-chip__meta-input');
    expect(input.element.value).toBe('1');
    expect(wrapper.find('.c-chip__meta').exists()).toBe(false);
    await input.setValue('0,75');
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.emitted('meta-change')?.[0]).toEqual(['0,75']);
    expect(wrapper.find('.c-chip__meta-input').exists()).toBe(false);
    expect(wrapper.get('.c-chip__meta').text()).toBe('1');
  });

  it('drops the typed meta on Esc, on an empty one and on the same one, and applies it on blur', async () => {
    const wrapper = mount(CChip, {
      props: { label: 'soft-clay', variant: 'attached', meta: '1', metaEditable: true },
    });
    await wrapper.get('.c-chip__body').trigger('click');
    await wrapper.get('.c-chip__meta-input').setValue('2');
    await wrapper.get('.c-chip__meta-input').trigger('keydown', { key: 'Escape', code: 'Escape' });
    await wrapper.get('.c-chip__body').trigger('click');
    await wrapper.get('.c-chip__meta-input').setValue('  ');
    await wrapper.get('.c-chip__meta-input').trigger('keydown', { key: 'Enter', code: 'Enter' });
    await wrapper.get('.c-chip__body').trigger('click');
    await wrapper.get('.c-chip__meta-input').trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.emitted('meta-change')).toBeUndefined();

    await wrapper.get('.c-chip__body').trigger('click');
    await wrapper.get('.c-chip__meta-input').setValue('1,5');
    await wrapper.get('.c-chip__meta-input').trigger('blur');
    expect(wrapper.emitted('meta-change')?.[0]).toEqual(['1,5']);
  });

  it('keeps the typed meta open and sends nothing when the window loses focus (Alt+Tab), and applies it on the next real blur', async () => {
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const wrapper = mount(CChip, {
      props: { label: 'soft-clay', variant: 'attached', meta: '1', metaEditable: true },
    });
    await wrapper.get('.c-chip__body').trigger('click');
    await wrapper.get('.c-chip__meta-input').setValue('1,5');
    await wrapper.get('.c-chip__meta-input').trigger('blur');
    expect(wrapper.emitted('meta-change')).toBeUndefined();
    expect(wrapper.find('.c-chip__meta-input').exists()).toBe(true);
    hasFocus.mockReturnValue(true);
    await wrapper.get('.c-chip__meta-input').trigger('blur');
    expect(wrapper.emitted('meta-change')?.[0]).toEqual(['1,5']);
    hasFocus.mockRestore();
  });

  it('shows a meta changed from outside while it is typed, and keeps it on blur', async () => {
    const wrapper = mount(CChip, {
      props: { label: 'soft-clay', variant: 'attached', meta: '1,00', metaEditable: true },
    });
    await wrapper.get('.c-chip__body').trigger('click');
    await wrapper.setProps({ meta: '1,10' });
    expect(wrapper.get<HTMLInputElement>('.c-chip__meta-input').element.value).toBe('1,10');
    await wrapper.get('.c-chip__meta-input').trigger('blur');
    expect(wrapper.emitted('meta-change')).toBeUndefined();
    expect(wrapper.get('.c-chip__meta').text()).toBe('1,10');
  });

  it('hands the focus to the chip button when Enter ends the typing', async () => {
    const wrapper = mount(CChip, {
      attachTo: document.body,
      props: { label: 'soft-clay', variant: 'attached', meta: '1', metaEditable: true },
    });
    await wrapper.get('.c-chip__body').trigger('click');
    await nextTick();
    expect(document.activeElement).toBe(wrapper.get('.c-chip__meta-input').element);
    await wrapper.get('.c-chip__meta-input').trigger('keydown', { key: 'Enter', code: 'Enter' });
    await nextTick();
    expect(document.activeElement).toBe(wrapper.get('.c-chip__body').element);
    wrapper.unmount();
  });

  it('keeps the keys of the typed meta to itself: Backspace does not remove the chip', async () => {
    const wrapper = mount(CChip, {
      props: { label: 'soft-clay', variant: 'attached', meta: '1', metaEditable: true },
    });
    await wrapper.get('.c-chip__body').trigger('click');
    await wrapper
      .get('.c-chip__meta-input')
      .trigger('keydown', { key: 'Backspace', code: 'Backspace' });
    expect(wrapper.emitted('remove')).toBeUndefined();
  });

  it('does not edit the meta of a chip that is not meta-editable', async () => {
    const wrapper = mount(CChip, { props: { label: 'soft-clay', variant: 'attached', meta: '1' } });
    await wrapper.get('.c-chip__body').trigger('click');
    expect(wrapper.find('.c-chip__meta-input').exists()).toBe(false);
    expect(wrapper.emitted('select')).toHaveLength(1);
  });
});
