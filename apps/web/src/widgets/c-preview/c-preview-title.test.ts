import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import CPreviewTitle from './c-preview-title/index.vue';

const NAME = 'red-scarf_qwen21_sketch_s201.png';

describe('the viewer’s title', () => {
  it('shows the whole file name and asks the viewer to copy it on a click, Enter or Space', async () => {
    const wrapper = mount(CPreviewTitle, { props: { name: NAME, copyable: true } });
    expect(wrapper.find('#c-preview-title').text()).toBe(NAME);
    const name = wrapper.find('.c-preview-title__name');
    await name.trigger('click');
    await name.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await name.trigger('keydown', { key: ' ', code: 'Space' });
    const word = w().web.widgets.cPreview.block.fileNameCopy;
    expect(wrapper.emitted('copy')).toEqual([
      [word, NAME],
      [word, NAME],
      [word, NAME],
    ]);
  });

  it('copies nothing while the frame is not loaded', async () => {
    const wrapper = mount(CPreviewTitle, { props: { name: 'Кадр', copyable: false } });
    await wrapper.find('.c-preview-title__name').trigger('click');
    expect(wrapper.emitted('copy')).toBeUndefined();
  });
});
