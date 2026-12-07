import { LLM_FIELDS } from '@onart/contracts';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import { MEMORY_WORDS } from '../../lib/index.ts';
import CCatalogPane from './index.vue';

import type { CatalogRow } from '../c-catalog-rows/catalog-row.ts';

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

describe('c-catalog-pane', () => {
  it('says a row’s download and cancel with the file the row acts on', async () => {
    const wrapper = mount(CCatalogPane, {
      props: {
        testPrefix: 'llm',
        search: '',
        filters: {},
        head: { sorts: [], sort: 'popular', fields: [], facets: [] },
        body: {
          rows: [
            row('a/one', { file: 'one-Q4.gguf' }),
            row('a/two', { action: 'cancel', word: '42%' }),
          ],
          list: { pending: false, failed: false, more: false, loading: false, empty: 'none' },
          none: { icon: 'llm', text: 'Моделей немає' },
        },
      },
    });
    await wrapper
      .find('[data-testid="llm-row-a/one"] [data-testid="llm-download"]')
      .trigger('click');
    await wrapper.find('[data-testid="llm-row-a/two"] [data-testid="llm-cancel"]').trigger('click');
    expect(wrapper.emitted('download')).toEqual([['a/one', 'one-Q4.gguf']]);
    expect(wrapper.emitted('cancel')).toEqual([['a/two', undefined]]);
  });

  it('ends a search’s empty state with «Показати всі», which clears the text, the tags and «Лише встановлені»', async () => {
    const wrapper = mount(CCatalogPane, {
      props: {
        testPrefix: 'llm',
        search: 'xyz',
        filters: { memory: 'vram' },
        installed: true,
        head: {
          sorts: [],
          sort: 'popular',
          fields: [{ ...LLM_FIELDS[0], label: 'Памʼять', words: MEMORY_WORDS }],
          facets: [],
        },
        body: {
          rows: [],
          list: { pending: false, failed: false, more: false, loading: false, empty: 'search' },
          none: { icon: 'llm', text: 'Моделей немає' },
        },
      },
    });
    await wrapper.get('[data-testid="llm-show-all"]').trigger('click');
    expect(wrapper.emitted('update:search')).toEqual([['']]);
    // every tag goes: the memory is back at its default, as in «Скинути»
    expect(wrapper.emitted('update:filters')).toEqual([[{}]]);
    expect(wrapper.emitted('update:installed')).toEqual([[false]]);
  });
});
