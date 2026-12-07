import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';

import { useSearchDraft } from './search-draft.ts';

import type { SearchDraft } from './search-draft.ts';

function setup(initial = '') {
  const applied = ref(initial);
  const seen: string[] = [];
  let search!: SearchDraft;
  const wrapper = mount(
    defineComponent({
      setup() {
        search = useSearchDraft(
          () => applied.value,
          (text) => seen.push(text),
        );
        return () => h('div');
      },
    }),
  );
  return { applied, seen, search, wrapper };
}

describe('useSearchDraft', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts from the applied text', () => {
    expect(setup('flux').search.draft.value).toBe('flux');
  });

  it('applies the last text once, 150 ms after the last key', async () => {
    const { search, seen } = setup();
    search.draft.value = 'f';
    await nextTick();
    vi.advanceTimersByTime(100);
    search.draft.value = 'fl';
    await nextTick();
    vi.advanceTimersByTime(149);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual(['fl']);
  });

  it('flush applies at once and cancels the pause', async () => {
    const { search, seen } = setup();
    search.draft.value = 'abl';
    await nextTick();
    search.flush();
    expect(seen).toEqual(['abl']);
    vi.advanceTimersByTime(500);
    expect(seen).toEqual(['abl']);
  });

  it('takes a search set from elsewhere and never applies the text it replaced', async () => {
    const { search, seen, applied } = setup();
    search.draft.value = 'typed';
    await nextTick();
    applied.value = 'from elsewhere';
    await nextTick();
    expect(search.draft.value).toBe('from elsewhere');
    vi.advanceTimersByTime(500);
    expect(seen).not.toContain('typed');
  });

  it('applies nothing after the row is gone', async () => {
    const { search, seen, wrapper } = setup();
    search.draft.value = 'late';
    await nextTick();
    wrapper.unmount();
    vi.advanceTimersByTime(500);
    expect(seen).toEqual([]);
  });
});
