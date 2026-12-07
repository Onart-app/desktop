import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';

import { useLlmView } from './stores.ts';

const KEY = 'onart.llm-hub.filters';

afterEach(() => {
  localStorage.removeItem(KEY);
});

describe('the «Асистент» view', () => {
  it('rests at the studio’s own defaults: recommended first, no filter chosen, the toggle off', () => {
    setActivePinia(createPinia());
    const view = useLlmView();
    expect(view.sort).toBe('recommended');
    expect(view.filters).toEqual({});
    expect(view.installed).toBe(false);
    expect(view.wide).toBeNull();
    expect(view.card).toBeNull();
  });

  it('remembers the filters and the toggle in the browser and reads them back, dropping what it does not know', async () => {
    setActivePinia(createPinia());
    const view = useLlmView();
    view.filters = { maker: ['Qwen'], memory: 'all' };
    view.installed = true;
    await nextTick();
    expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual({
      maker: ['Qwen'],
      memory: 'all',
    });
    localStorage.setItem(KEY, JSON.stringify({ memory: 'vram', colour: ['red'], installed: true }));
    setActivePinia(createPinia());
    const again = useLlmView();
    expect(again.filters).toEqual({ memory: 'vram' });
    expect(again.installed).toBe(false);
  });
});
