import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { useCatalogToggles } from '../../shared/lib/index.ts';
import { useLoraHubView } from './stores.ts';

describe('useLoraHubView', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('rests at «Без 18+» and remembers the filters, an empty choice too, in this browser', async () => {
    const first = useLoraHubView();
    expect(first.filters).toEqual({ adult: 'hide' });
    first.filters = { adult: 'only', author: ['acme'] };
    await nextTick();
    expect(JSON.parse(localStorage.getItem('onart.lora-hub.filters') ?? 'null')).toEqual({
      adult: 'only',
      author: ['acme'],
    });
    setActivePinia(createPinia());
    const second = useLoraHubView();
    expect(second.filters).toEqual({ adult: 'only', author: ['acme'] });
    // «Скинути все» leaves `{}`: that is a choice, it is saved and the next visit does not fall back to «Без 18+»
    second.filters = {};
    await nextTick();
    setActivePinia(createPinia());
    expect(useLoraHubView().filters).toEqual({});
  });

  it('reads the words the 18+ switch saved before the filters, and drops what the catalog does not know', () => {
    localStorage.setItem('onart.lora-hub.adult', 'shown');
    expect(useLoraHubView().filters).toEqual({});
    setActivePinia(createPinia());
    localStorage.setItem('onart.lora-hub.adult', 'only');
    expect(useLoraHubView().filters).toEqual({ adult: 'only' });
    setActivePinia(createPinia());
    localStorage.setItem(
      'onart.lora-hub.filters',
      JSON.stringify({ colour: ['red'], compat: 'any', adult: 'maybe' }),
    );
    expect(useLoraHubView().filters).toEqual({ compat: 'any' });
  });

  it('does not remember the «Лише встановлені» toggle: an old stored one is ignored and leaves the key with the next save, the filters stay', async () => {
    localStorage.setItem(
      'onart.lora-hub.filters',
      JSON.stringify({ adult: 'only', installed: true }),
    );
    const view = useLoraHubView();
    expect(view.installed).toBe(false);
    expect(view.filters).toEqual({ adult: 'only' });
    view.installed = true;
    view.filters = { adult: 'only', author: ['acme'] };
    await nextTick();
    expect(JSON.parse(localStorage.getItem('onart.lora-hub.filters') ?? 'null')).toEqual({
      adult: 'only',
      author: ['acme'],
    });
    setActivePinia(createPinia());
    const again = useLoraHubView();
    expect(again.installed).toBe(false);
    expect(again.filters).toEqual({ adult: 'only', author: ['acme'] });
  });

  it('turns the toggle off with the one owner’s reset and keeps the other saved filters', async () => {
    const view = useLoraHubView();
    view.filters = { adult: 'only', author: ['acme'] };
    view.installed = true;
    await nextTick();
    useCatalogToggles().reset();
    expect(view.installed).toBe(false);
    expect(view.filters).toEqual({ adult: 'only', author: ['acme'] });
    expect(JSON.parse(localStorage.getItem('onart.lora-hub.filters') ?? 'null')).toEqual({
      adult: 'only',
      author: ['acme'],
    });
  });

  it('aims the section at a model’s list: every LoRA, no page, no search, the sort stays', () => {
    const view = useLoraHubView();
    view.installed = true;
    view.search = 'ink';
    view.openRepo = 'acme/x';
    view.sort = 'liked';
    view.showHub('qwen-image-2.1');
    expect(view).toMatchObject({
      installed: false,
      model: 'qwen-image-2.1',
      search: '',
      openRepo: null,
      openLocal: null,
      sort: 'liked',
    });
  });
});
