import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDiffusionView } from './stores.ts';

const KEY = 'onart.diffusion.filters';

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('useDiffusionView', () => {
  it('remembers the filters in onart.diffusion.filters, and forgets them when they are all at their defaults', async () => {
    const view = useDiffusionView();
    view.filters = { memory: 'vram', maker: ['Qwen'] };
    await nextTick();
    expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual({
      memory: 'vram',
      maker: ['Qwen'],
    });
    view.filters = {};
    await nextTick();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('opens whole: a stored «Лише встановлені» is ignored and the toggle is never written, the filters are remembered', async () => {
    localStorage.setItem(KEY, JSON.stringify({ installed: true }));
    const view = useDiffusionView();
    expect(view.installed).toBe(false);
    view.installed = true;
    await nextTick();
    expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual({ installed: true });
    view.filters = { maker: ['Qwen'] };
    await nextTick();
    expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual({ maker: ['Qwen'] });
    setActivePinia(createPinia());
    const again = useDiffusionView();
    expect(again.installed).toBe(false);
    expect(again.filters).toEqual({ maker: ['Qwen'] });
    again.filters = {};
    await nextTick();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('starts empty on a damaged value and on a blocked storage, and still works', async () => {
    localStorage.setItem(KEY, '{not json');
    setActivePinia(createPinia());
    expect(useDiffusionView().filters).toEqual({});
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    setActivePinia(createPinia());
    const view = useDiffusionView();
    expect(view.filters).toEqual({});
    view.filters = { maker: ['Qwen'] };
    await nextTick();
    expect(view.filters).toEqual({ maker: ['Qwen'] });
  });
});
