import { LLM_FIELDS } from '@onart/contracts';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { until } from '../../../testing/until.ts';
import { w } from '../../i18n/index.ts';
import { MEMORY_WORDS, useActStore } from '../../lib/index.ts';
import { clearToasts, toasts, undoToast } from '../c-toast-host/toasts.ts';
import CCatalogHead from './index.vue';

import type { Facet, Filters } from '@onart/contracts';

import type { CatalogField } from '../../lib/index.ts';

const FIELDS: readonly CatalogField[] = [
  { ...LLM_FIELDS[0], label: 'Memory', words: MEMORY_WORDS },
  { ...LLM_FIELDS[1], label: 'Maker' },
  { ...LLM_FIELDS[4], label: 'Quant' },
];
const SORTS = [
  { value: 'recommended', label: 'Рекомендовані', icon: 'recommended' },
  { value: 'popular', label: 'Популярні', icon: 'download' },
  { value: 'likes', label: 'Вподобані', icon: 'likes' },
  { value: 'new', label: 'Нові', icon: 'recent' },
] as const;

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
});
afterEach(() => {
  clearToasts();
  vi.useRealTimers();
  document.body.replaceChildren();
});

function mountHead(props: { filters?: Filters; search?: string; sort?: string } = {}) {
  return mount(CCatalogHead, {
    attachTo: document.body,
    props: {
      search: '',
      sorts: SORTS,
      sort: 'recommended',
      fields: FIELDS,
      filters: {},
      ...props,
    },
  });
}

describe('c-catalog-head: the search', () => {
  it('spans the row and applies what is typed after a pause, Enter at once', async () => {
    const wrapper = mountHead();
    const input = wrapper.get('[data-testid="catalog-search"]');
    await input.setValue('qwen');
    expect(wrapper.emitted('update:search')).toBeUndefined();
    vi.advanceTimersByTime(150);
    expect(wrapper.emitted('update:search')).toEqual([['qwen']]);
    await input.setValue('qwen3');
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.emitted('update:search')?.at(-1)).toEqual(['qwen3']);
    expect(wrapper.emitted('submit')).toHaveLength(1);
  });

  it('clears with its ×, which exists only while there is text', async () => {
    const wrapper = mountHead({ search: 'gemma' });
    await wrapper.get('[data-testid="catalog-search-clear"]').trigger('click');
    expect(wrapper.emitted('update:search')?.at(-1)).toEqual(['']);
    await wrapper.setProps({ search: '' });
    expect(wrapper.find('[data-testid="catalog-search-clear"]').exists()).toBe(false);
  });

  it('takes Esc to empty a typed text, and lets Esc on an empty field go on to the window', async () => {
    const wrapper = mountHead({ search: 'gemma' });
    const input = wrapper.get<HTMLInputElement>('[data-testid="catalog-search"]');
    const press = (): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      input.element.dispatchEvent(event);
      return event;
    };
    expect(press().defaultPrevented).toBe(true);
    await nextTick();
    expect(input.element.value).toBe('');
    expect(wrapper.emitted('update:search')?.at(-1)).toEqual(['']);
    expect(press().defaultPrevented).toBe(false);
  });
});

describe('c-catalog-head: the sort and the filter button', () => {
  it('opens the filter on a press, says so, and lights a dot exactly while a tag shows', async () => {
    const wrapper = mountHead();
    const button = wrapper.get('[data-testid="catalog-filter"]');
    expect(button.attributes('aria-expanded')).toBe('false');
    // how the catalog opens is no tag and lights no dot
    expect(wrapper.find('[data-testid="catalog-tags"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="icon-badge"]').exists()).toBe(false);
    await button.trigger('click');
    expect(wrapper.emitted('update:filterOpen')).toEqual([[true]]);
    await wrapper.setProps({ filters: { memory: 'all' } });
    expect(wrapper.find('[data-testid="catalog-tag-memory"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="icon-badge"]').exists()).toBe(true);
    await wrapper.setProps({ filters: {} });
    expect(wrapper.find('[data-testid="icon-badge"]').exists()).toBe(false);
  });
});

describe('c-catalog-head: the sort menu', () => {
  it('opens the sorts under the button, applies the picked one and closes', async () => {
    const wrapper = mountHead();
    await wrapper.get('[data-testid="catalog-sort"]').trigger('click');
    await vi.advanceTimersByTimeAsync(50);
    const rows = [
      ...document.body.querySelectorAll<HTMLElement>('[role="menuitemradio"], [role="menuitem"]'),
    ];
    expect(rows.map((row) => row.textContent.trim())).toEqual(SORTS.map((one) => one.label));
    rows[3]?.click();
    await vi.advanceTimersByTimeAsync(50);
    expect(wrapper.emitted('update:sort')).toEqual([['new']]);
    expect(document.body.querySelector('[role="menu"]')).toBeNull();
    wrapper.unmount();
  });
});

describe('c-catalog-head: the tags', () => {
  it('clears one field with its ×, the others stay (the memory goes back to its default)', async () => {
    const wrapper = mountHead({ filters: { maker: ['Qwen'], memory: 'all' } });
    await wrapper.get('[data-testid="catalog-tag-maker"] button').trigger('click');
    expect(wrapper.emitted('update:filters')).toEqual([[{ memory: 'all' }]]);
    await wrapper.get('[data-testid="catalog-tag-memory"] button').trigger('click');
    expect(wrapper.emitted('update:filters')?.at(-1)).toEqual([{ maker: ['Qwen'] }]);
  });

  it('offers «Скасувати» after a tag’s ×, which puts that field’s choice back over what the filters hold by then', async () => {
    const wrapper = mountHead({ filters: { maker: ['Qwen'], memory: 'all' } });
    await wrapper.get('[data-testid="catalog-tag-maker"] button').trigger('click');
    expect(toasts.map((toast) => toast.text)).toEqual([
      w().web.shared.ui.catalogHead.removed('Maker: Qwen'),
    ]);
    // the caller applied the first change and the user moved on: another field was set meanwhile
    await wrapper.setProps({ filters: { memory: 'all', quant: ['Q8_0'] } });
    undoToast(toasts[0]?.id ?? 0);
    await until(() => {
      expect(wrapper.emitted('update:filters')?.at(-1)).toEqual([
        { memory: 'all', quant: ['Q8_0'], maker: ['Qwen'] },
      ]);
    });
  });

  it('ends the act when its undo comes after the head has gone: the row dies, nothing claims a rollback', async () => {
    const wrapper = mountHead({ filters: { maker: ['Qwen'] } });
    await wrapper.get('[data-testid="catalog-tag-maker"] button').trigger('click');
    const events = wrapper.emitted('update:filters') ?? [];
    const before = events.length;
    wrapper.unmount();
    undoToast(toasts[0]?.id ?? 0);
    await until(() => {
      expect(useActStore().rows[0]?.state).toBe('dead');
    });
    expect(events).toHaveLength(before);
  });

  it('keeps no undo for «Скинути»', async () => {
    const wrapper = mountHead({ filters: { memory: 'all', maker: ['Qwen'] } });
    await wrapper.get('[data-testid="catalog-reset"]').trigger('click');
    expect(toasts).toHaveLength(0);
  });

  it('offers «Скинути» from two tags and puts every field back at how the catalog opens', async () => {
    const one = mountHead({ filters: { memory: 'all' } });
    expect(one.find('[data-testid="catalog-reset"]').exists()).toBe(false);
    const wrapper = mountHead({ filters: { memory: 'all', maker: ['Qwen'], quant: ['Q8_0'] } });
    expect(wrapper.get('[data-testid="catalog-reset"]').text()).toBe(
      w().web.shared.ui.catalogHead.reset,
    );
    await wrapper.get('[data-testid="catalog-reset"]').trigger('click');
    expect(wrapper.emitted('update:filters')).toEqual([[{}]]);
  });
});

describe('c-catalog-head: the popover', () => {
  it('opens the filter under its button with the counts it was given, and passes the choices and the long field’s ask on', async () => {
    const wrapper = mount(CCatalogHead, {
      attachTo: document.body,
      props: {
        search: '',
        sorts: SORTS,
        sort: 'recommended',
        fields: FIELDS,
        filters: {},
        filterOpen: true,
        facets: [
          {
            field: 'memory',
            kind: 'single',
            values: [
              { value: 'vram', count: 3 },
              { value: 'all', count: 9 },
            ],
            more: 0,
          },
          { field: 'maker', kind: 'multi', values: [{ value: 'Qwen', count: 4 }], more: 7 },
        ],
      },
    });
    await vi.advanceTimersByTimeAsync(50);
    const panel = document.body.querySelector('.c-popover');
    expect(panel?.getAttribute('aria-label')).toBe(w().web.shared.ui.filters);
    document.body.querySelector<HTMLElement>('[data-testid="filter-value-all"]')?.click();
    expect(wrapper.emitted('update:filters')).toEqual([[{ memory: 'all' }]]);
    document.body.querySelector<HTMLElement>('[data-testid="filter-field-maker"]')?.click();
    await vi.advanceTimersByTimeAsync(50);
    // the long field asks for its whole list the moment it is current
    expect(wrapper.emitted('expand')).toEqual([['maker']]);
    wrapper.unmount();
  });
});

describe('c-catalog-head: the filter offers a choice', () => {
  const one = (field: string): Facet => ({
    field,
    kind: 'multi',
    values: [{ value: 'a', count: 5 }],
    more: 0,
  });

  it('draws no filter button when no field has two values with rows, and draws it with a field that has', async () => {
    const wrapper = mountHead();
    await wrapper.setProps({ facets: [one('memory'), one('maker'), one('quant')] });
    expect(wrapper.find('[data-testid="catalog-filter"]').exists()).toBe(false);
    await wrapper.setProps({ filters: { maker: ['a'] } });
    expect(wrapper.find('[data-testid="catalog-filter"]').exists()).toBe(true);
  });

  it('never lists the source as a field: the icon beside the search is its only door', async () => {
    const provider: CatalogField = { id: 'provider', kind: 'multi', label: 'Джерело' };
    const wrapper = mountHead({ filters: {} });
    await wrapper.setProps({
      fields: [...FIELDS, provider],
      filterOpen: true,
      facets: [
        one('maker'),
        {
          field: 'provider',
          kind: 'multi',
          values: [
            { value: 'huggingface', count: 4 },
            { value: 'local', count: 2 },
          ],
          more: 0,
        },
      ],
    });
    await vi.advanceTimersByTimeAsync(50);
    expect(document.body.querySelector('[data-testid="filter-field-provider"]')).toBeNull();
    expect(document.body.querySelector('[data-testid="filter-field-maker"]')).toBeNull();
    wrapper.unmount();
  });
});

describe('c-catalog-head: a chosen source', () => {
  it('shows only as the icon beside the search: no tag, no dot, and «Скинути» is not offered for it alone', async () => {
    const provider: CatalogField = { id: 'provider', kind: 'multi', label: 'Джерело' };
    const wrapper = mountHead({ filters: { provider: ['local'] } });
    await wrapper.setProps({
      fields: [...FIELDS, provider],
      providers: [
        { provider: 'huggingface', count: 4 },
        { provider: 'local', count: 2 },
      ],
    });
    expect(wrapper.find('[data-testid="catalog-provider"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="catalog-tags"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="catalog-reset"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="catalog-filter"] [data-testid="icon-badge"]').exists()).toBe(
      false,
    );
  });
});

describe('c-catalog-head: the «Лише встановлені» toggle', () => {
  it('ends the row after the filter, shows its state as pressed and asks for the opposite on a press', async () => {
    const wrapper = mountHead();
    await wrapper.setProps({ installed: false });
    const button = wrapper.get('[data-testid="catalog-installed"]');
    expect(button.attributes('aria-pressed')).toBe('false');
    expect(button.attributes('aria-label')).toBe(w().web.shared.ui.catalogHead.installedOnly);
    const buttons = wrapper.findAll(
      '.c-catalog-head__row > button, .c-catalog-head__row > .c-catalog-head__button',
    );
    expect(buttons.at(-1)?.attributes('data-testid')).toBe('catalog-installed');
    await button.trigger('click');
    expect(wrapper.emitted('update:installed')).toEqual([[true]]);
    await wrapper.setProps({ installed: true });
    expect(wrapper.get('[data-testid="catalog-installed"]').attributes('aria-pressed')).toBe(
      'true',
    );
    await wrapper.get('[data-testid="catalog-installed"]').trigger('click');
    expect(wrapper.emitted('update:installed')?.at(-1)).toEqual([false]);
  });
});
