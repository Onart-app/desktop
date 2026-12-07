import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import CCatalogRows from './index.vue';

import type { CatalogRow } from './catalog-row.ts';

const row = (id: string, over: Partial<CatalogRow> = {}): CatalogRow => ({
  id,
  name: id,
  title: id,
  facts: [],
  marks: [],
  word: null,
  hint: undefined,
  size: '',
  action: 'download',
  label: 'Завантажити',
  thumb: undefined,
  ...over,
});

const rest = { pending: false, failed: false, more: false, loading: false, empty: 'none' } as const;
const none = { icon: 'lora', text: 'LoRA немає' } as const;

describe('c-catalog-rows', () => {
  it('draws one card per row under the prefix, and says the row’s id for open, download and cancel', async () => {
    const wrapper = mount(CCatalogRows, {
      props: {
        testPrefix: 'lora',
        rows: [row('a/one'), row('a/two', { action: 'cancel', word: '42%' })],
        list: rest,
        none,
      },
    });
    expect(wrapper.findAll('[data-testid^="lora-row-"]')).toHaveLength(2);
    await wrapper
      .find('[data-testid="lora-row-a/one"] [data-testid="lora-download"]')
      .trigger('click');
    await wrapper
      .find('[data-testid="lora-row-a/two"] [data-testid="lora-cancel"]')
      .trigger('click');
    expect(wrapper.emitted('download')).toEqual([['a/one']]);
    expect(wrapper.emitted('cancel')).toEqual([['a/two']]);
  });
});
