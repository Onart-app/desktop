import { describe, expect, it } from 'vitest';

import { frameActionForKey, frameMenuEntries, trashMenuEntries, viewAction } from './frame-menu.ts';

import { flatMenu } from '../../testing/menu-flat.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

const row = (entries: MenuEntry[], value: string): MenuEntry | undefined =>
  flatMenu(entries).find(
    (entry) => typeof entry !== 'string' && 'value' in entry && entry.value === value,
  );

describe('«На початок» and «У кінець»', () => {
  const options = { allLiked: false, allDisliked: false, canOrder: true };

  it('are not drawn where the time order stands («Обране», the viewer’s menu, the trash) nor keycapped on the phone’s sheet', () => {
    expect(
      row(frameMenuEntries(1, { allLiked: false, allDisliked: false }), 'to-start'),
    ).toBeUndefined();
    expect(row(trashMenuEntries(1), 'to-end')).toBeUndefined();
    expect(row(frameMenuEntries(1, { ...options, sheet: true }), 'to-end')).not.toHaveProperty(
      'kbd',
    );
  });

  it('are keys of the gallery that do nothing in the trash', () => {
    expect(
      frameActionForKey({
        code: 'BracketRight',
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
        metaKey: false,
      }),
    ).toBe('to-start');
    expect(
      frameActionForKey({
        code: 'BracketLeft',
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
        metaKey: false,
      }),
    ).toBe('to-end');
    expect(viewAction('to-start', true)).toBeNull();
    expect(viewAction('to-end', false)).toBe('to-end');
  });
});
