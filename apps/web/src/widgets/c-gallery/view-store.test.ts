import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { ROW_DEFAULT, ROW_MAX, ROW_MIN, useGalleryView } from './view-store.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(() => {
  localStorage.clear();
});

describe('the gallery view', () => {
  it('remembers its choices for the next visit', async () => {
    const view = useGalleryView();
    view.grouped = true;
    view.filter = 'not-like';
    view.author = 'agent';
    view.rowHeight = 280;
    await nextTick();
    setActivePinia(createPinia());
    const again = useGalleryView();
    expect(again.grouped).toBe(true);
    expect(again.filter).toBe('not-like');
    expect(again.author).toBe('agent');
    expect(again.rowHeight).toBe(280);
  });

  it('reads the old «Лише вибрані» as «Вподобані»', () => {
    localStorage.setItem('onart.gallery', JSON.stringify({ filter: 'starred' }));
    expect(useGalleryView().filter).toBe('like');
  });

  it('does not bring the user back to «Дизлайкнуті»', async () => {
    const view = useGalleryView();
    view.filter = 'dislike';
    await nextTick();
    setActivePinia(createPinia());
    expect(useGalleryView().filter).toBe('not-dislike');
  });

  it('reads the earlier «Усі + Вподобані» as the set of the unvoted and the liked', () => {
    localStorage.setItem('onart.gallery', JSON.stringify({ filter: 'all-like' }));
    expect(useGalleryView().filter).toBe('not-dislike');
  });

  it('keeps a stored «Усі» as a choice', () => {
    localStorage.setItem('onart.gallery', JSON.stringify({ filter: 'all' }));
    expect(useGalleryView().filter).toBe('all');
  });

  it('keeps a saved row height inside the slider`s range', () => {
    localStorage.setItem('onart.gallery', JSON.stringify({ rowHeight: 10_000 }));
    expect(useGalleryView().rowHeight).toBe(ROW_MAX);
    setActivePinia(createPinia());
    localStorage.setItem('onart.gallery', JSON.stringify({ rowHeight: 3 }));
    expect(useGalleryView().rowHeight).toBe(ROW_MIN);
  });

  it('starts at the middle of the slider', () => {
    expect(useGalleryView().rowHeight).toBe(420);
    expect(ROW_DEFAULT).toBe((ROW_MIN + ROW_MAX) / 2);
  });

  it('reads a stored 200, the earlier default, as no choice and keeps any other height', () => {
    localStorage.setItem('onart.gallery', JSON.stringify({ rowHeight: 200, grouped: true }));
    const view = useGalleryView();
    expect(view.rowHeight).toBe(ROW_DEFAULT);
    expect(view.grouped).toBe(true);
    setActivePinia(createPinia());
    localStorage.setItem('onart.gallery', JSON.stringify({ rowHeight: 312 }));
    expect(useGalleryView().rowHeight).toBe(312);
  });

  it('ignores a saved value of the wrong shape', () => {
    localStorage.setItem(
      'onart.gallery',
      JSON.stringify({ rowHeight: 'big', filter: 7, grouped: 1, author: 'robot' }),
    );
    const view = useGalleryView();
    expect(view.rowHeight).toBe(ROW_DEFAULT);
    expect(view.filter).toBe('not-dislike');
    expect(view.author).toBe('all');
    localStorage.setItem('onart.gallery', '{not json');
    setActivePinia(createPinia());
    expect(useGalleryView().grouped).toBe(false);
  });
});
