import { LLM_FIELDS, SIZE_CLASSES } from '@onart/contracts';
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MEMORY_WORDS, SIZE_WORDS } from '../../lib/index.ts';
import { FILTER_PAGE } from './filter-pages.ts';
import CFilterPopover from './index.vue';

import type { Facet } from '@onart/contracts';
import type { VueWrapper } from '@vue/test-utils';

import type { CatalogField } from '../../lib/index.ts';

const FIELDS: readonly CatalogField[] = [
  { ...LLM_FIELDS[0], label: 'Памʼять', words: MEMORY_WORDS },
  { ...LLM_FIELDS[1], label: 'Розробник' },
  { ...LLM_FIELDS[5], label: 'Розмір', words: SIZE_WORDS, order: SIZE_CLASSES },
];

const FACETS: readonly Facet[] = [
  {
    field: 'memory',
    kind: 'single',
    values: [
      { value: 'vram', count: 0 },
      { value: 'vram-ram', count: 120 },
      { value: 'all', count: 1284 },
    ],
    more: 0,
  },
  {
    field: 'maker',
    kind: 'multi',
    values: [
      { value: 'Qwen', count: 410 },
      { value: 'Google', count: 220 },
      { value: 'Meta', count: 0 },
    ],
    more: 214,
  },
  {
    field: 'size',
    kind: 'multi',
    values: [
      { value: '<10B', count: 300 },
      { value: '<5B', count: 700 },
    ],
    more: 0,
  },
];

const mounted: VueWrapper[] = [];

function setup(props: Record<string, unknown> = {}): { wrapper: VueWrapper; anchor: HTMLElement } {
  const anchor = document.createElement('button');
  document.body.append(anchor);
  const wrapper = mount(CFilterPopover, {
    attachTo: document.body,
    props: { anchor, fields: FIELDS, filters: {}, facets: FACETS, open: true, ...props },
  });
  mounted.push(wrapper);
  return { wrapper, anchor };
}

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
const find = (selector: string): HTMLElement | null =>
  document.body.querySelector<HTMLElement>(selector);
const all = (selector: string): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>(selector),
];
const press = async (key: string, init: KeyboardEventInit = {}): Promise<void> => {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true, ...init }),
  );
  await settle();
};

/** The caller’s answer to `expand`: the maker field with `count` values, none left out. */
function wholeMakers(count: number): Facet {
  return {
    field: 'maker',
    kind: 'multi',
    values: Array.from({ length: count }, (_, i) => ({
      value: `maker-${String(i)}`,
      count: 100 - i,
    })),
    more: 0,
  };
}

/** Types `text` into the values pane’s search field and returns the field. */
function typeInSearch(text: string): HTMLInputElement {
  const search = find('[data-testid="filter-search"]');
  if (!(search instanceof HTMLInputElement)) throw new Error('search field expected');
  search.value = text;
  search.dispatchEvent(new Event('input', { bubbles: true }));
  return search;
}

describe('c-filter-popover', () => {
  it('applies a choice at once: a radio sets the option, a checkbox toggles a value', async () => {
    const { wrapper } = setup();
    await settle();
    find('[data-testid="filter-value-all"]')?.click();
    expect(wrapper.emitted('update:filters')?.[0]).toEqual([{ memory: 'all' }]);
    find('[data-testid="filter-field-maker"]')?.click();
    await settle();
    const boxes = all('.c-filter-values__value');
    expect(boxes.map((row) => row.getAttribute('role'))).toEqual(['checkbox', 'checkbox']);
    find('[data-testid="filter-value-Google"]')?.click();
    expect(wrapper.emitted('update:filters')?.[1]).toEqual([{ maker: ['Google'] }]);
  });

  it('focuses the chosen field on open and moves with ↓, the values following the focus', async () => {
    setup();
    await settle();
    expect(document.activeElement?.getAttribute('data-field-row')).toBe('memory');
    await press('ArrowDown');
    expect(document.activeElement?.getAttribute('data-field-row')).toBe('maker');
    expect(find('[data-pane="values"]')?.dataset.testid).toBe('filter-values-maker');
  });

  it('goes to the values with →, walks them with ↑ ↓, chooses with Space and comes back with ←', async () => {
    const { wrapper } = setup();
    await settle();
    await press('ArrowDown');
    await press('ArrowRight');
    // the long field’s search is the pane’s first stop
    expect(document.activeElement?.hasAttribute('data-search')).toBe(true);
    await press('ArrowDown');
    expect(document.activeElement?.getAttribute('data-value-row')).toBe('Qwen');
    await press('ArrowDown');
    expect(document.activeElement?.getAttribute('data-value-row')).toBe('Google');
    await press(' ');
    expect(wrapper.emitted('update:filters')?.at(-1)).toEqual([{ maker: ['Google'] }]);
    await press('Enter');
    expect(wrapper.emitted('update:filters')).toHaveLength(2);
    await press('ArrowUp');
    expect(document.activeElement?.getAttribute('data-value-row')).toBe('Qwen');
    await press('ArrowLeft');
    expect(document.activeElement?.getAttribute('data-field-row')).toBe('maker');
  });

  it('asks for a long field’s whole list when it becomes current, with its search at once', async () => {
    const { wrapper } = setup();
    await settle();
    // the first field is short: nothing is asked and it has no search
    expect(wrapper.emitted('expand')).toBeUndefined();
    expect(find('[data-testid="filter-search"]')).toBeNull();
    find('[data-testid="filter-field-maker"]')?.click();
    await settle();
    expect(wrapper.emitted('expand')).toEqual([['maker']]);
    const search = typeInSearch('goo');
    await settle();
    expect(document.activeElement).toBe(search);
    expect(all('.c-filter-values__value').map((row) => row.dataset.valueRow)).toEqual(['Google']);
    // Space typed in the search is text, not a choice; ↓ leaves it for the first value
    await press(' ');
    expect(wrapper.emitted('update:filters')).toBeUndefined();
    await press('ArrowDown');
    expect(document.activeElement?.getAttribute('data-value-row')).toBe('Google');
    // the caller keeps one field’s list: coming back to the field asks again
    await wrapper.setProps({ facets: [FACETS[0], FACETS[1], { ...FACETS[2], more: 3 }] });
    find('[data-testid="filter-field-size"]')?.click();
    await settle();
    find('[data-testid="filter-field-maker"]')?.click();
    await settle();
    expect(wrapper.emitted('expand')).toEqual([['maker'], ['size'], ['maker']]);
  });

  it('draws a long field’s list a page at a time: ↓ and End bring more, the search reaches all', async () => {
    const { wrapper } = setup();
    await settle();
    find('[data-testid="filter-field-maker"]')?.click();
    await settle();
    // the caller answers with the whole list
    await wrapper.setProps({ facets: [FACETS[0], wholeMakers(70), FACETS[2]] });
    await settle();
    expect(all('.c-filter-values__value')).toHaveLength(FILTER_PAGE);
    expect(find('[data-testid="filter-values-wait"]')).toBeNull();
    await press('ArrowDown');
    for (let i = 1; i < FILTER_PAGE; i += 1) {
      await press('ArrowDown');
    }
    expect(document.activeElement?.getAttribute('data-value-row')).toBe(
      `maker-${String(FILTER_PAGE - 1)}`,
    );
    await press('ArrowDown');
    expect(all('.c-filter-values__value')).toHaveLength(2 * FILTER_PAGE);
    expect(document.activeElement?.getAttribute('data-value-row')).toBe(
      `maker-${String(FILTER_PAGE)}`,
    );
    await press('End');
    expect(all('.c-filter-values__value')).toHaveLength(70);
    expect(document.activeElement?.getAttribute('data-value-row')).toBe('maker-69');
    // a value not drawn yet is found by the search, over the whole list
    await press('Home');
    typeInSearch('maker-6');
    await settle();
    expect(all('.c-filter-values__value').map((row) => row.dataset.valueRow)).toContain('maker-69');
    expect(all('.c-filter-values__value').length).toBeLessThan(30);
  });

  it('clears the typed search with Esc first, and closes on the next Esc', async () => {
    const { wrapper } = setup();
    await settle();
    find('[data-testid="filter-field-maker"]')?.click();
    await settle();
    typeInSearch('goo');
    await settle();
    await press('Escape');
    expect(wrapper.emitted('update:open')).toBeUndefined();
    expect((find('[data-testid="filter-search"]') as HTMLInputElement | null)?.value).toBe('');
    await press('Escape');
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });
});
