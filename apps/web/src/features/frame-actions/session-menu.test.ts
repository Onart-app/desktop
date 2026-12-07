import { describe, expect, it } from 'vitest';

import { fitsCount, frameActionForKey, frameMenuEntries, sessionAction } from './frame-menu.ts';

import { w } from '../../shared/i18n/index.ts';
import { shortcutKeys } from '../../shared/lib/index.ts';
import { menuLabels } from '../../testing/menu-flat.ts';

import type { KeyPress } from '../../shared/lib/index.ts';

const chord = (code: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  code,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

const labels = menuLabels;

describe('the menu of the anonymous session', () => {
  const session = { allLiked: false, allDisliked: false, anonymous: true } as const;

  it('has no votes, no «Обране» and no «У кошик»: «Зберегти в колекцію…» and the red «Видалити» end it, and no folder', () => {
    const entries = frameMenuEntries(1, session);
    const rows = labels(entries);

    const { comment, keepInCollection } = w().web.features.frameActions.rows;
    expect(rows.slice(-3)).toEqual([comment, keepInCollection, w().common.delete]);
    for (const gone of ['Подобається', 'Не подобається', 'Додати в обране', 'У кошик']) {
      expect(rows).not.toContain(gone);
    }
    expect(rows).not.toContain(w().web.features.frameActions.rows.reveal);
    expect(entries.at(-1)).toMatchObject({
      value: 'trash',
      icon: 'delete-forever',
      danger: true,
      kbd: shortcutKeys('frame.trash'),
    });
  });

  it('drops the keys of what it does not have, and lets Del delete on any device', () => {
    for (const action of ['like', 'dislike', 'favorite', 'restore', 'purge'] as const) {
      expect(sessionAction(action)).toBeNull();
    }
    expect(sessionAction('trash')).toBe('trash');
    expect(sessionAction('move')).toBe('move');
  });
});

describe('«Вибілити фон»', () => {
  const plain = { allLiked: false, allDisliked: false };

  it('puts «Вибілити фон» beside «Вирізати фон», for one frame and for a selection, with no key', () => {
    for (const count of [1, 5]) {
      const found = labels(frameMenuEntries(count, plain));
      const at = found.findIndex((label) => label.startsWith('Вирізати фон'));
      const whiten = w().web.features.frameActions.rows.whiten;
      expect(found[at + 1]).toBe(count > 1 ? `${whiten} (${String(count)})` : whiten);
    }
    expect(fitsCount('whiten', 5)).toBe(true);
    expect(frameActionForKey(chord('KeyB', { shiftKey: true }))).toBeNull();
  });
});
