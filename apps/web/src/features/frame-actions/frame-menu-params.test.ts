import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { frameMenuEntries, requestlessAction, trashMenuEntries } from './frame-menu.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

const APPLY = 'Застосувати параметри';

const labels = (entries: MenuEntry[]): string[] =>
  entries.map((entry) => (typeof entry === 'string' ? '---' : 'label' in entry ? entry.label : ''));

const rows = (count: number, options: { withRequest?: number } = {}): string[] =>
  labels(frameMenuEntries(count, { allLiked: false, allDisliked: false, ...options }));

describe('«Застосувати параметри»', () => {
  it('is a row of one generated frame, left out for a crowd', () => {
    expect(rows(1)).toContain(APPLY);
    expect(rows(3)).not.toContain(APPLY);
  });

  it('is left out for an imported picture and for a frame a procedure made, in both menus', () => {
    expect(rows(1, { withRequest: 0 })).not.toContain(APPLY);
    expect(requestlessAction('params')).toBeNull();
    expect(labels(trashMenuEntries(1))).toContain(APPLY);
    expect(labels(trashMenuEntries(1, { withRequest: 0 }))).not.toContain(APPLY);
  });
});

describe('«Той самий кадр на іншій моделі»', () => {
  const OTHER = 'Той самий кадр на іншій моделі';

  it('is a row of one generated frame beside «Застосувати параметри», left out for a crowd, an imported picture and the trash', () => {
    const one = rows(1);
    expect(one.indexOf(OTHER)).toBe(one.indexOf(APPLY) + 1);
    expect(rows(3)).not.toContain(OTHER);
    expect(rows(1, { withRequest: 0 })).not.toContain(OTHER);
    expect(requestlessAction('other-model')).toBeNull();
    expect(labels(trashMenuEntries(1))).not.toContain(OTHER);
  });
});

describe('«Порівняти з оригіналом»', () => {
  const COMPARE = w().web.features.frameActions.rows.compareOriginal;
  const OTHER = w().web.features.frameActions.rows.otherModel;

  it('stands right after «Той самий кадр на іншій моделі», only where the frame’s original is still there', () => {
    expect(rows(1)).not.toContain(COMPARE);
    const shown = labels(
      frameMenuEntries(1, { allLiked: false, allDisliked: false, canCompareOriginal: true }),
    );
    expect(shown.indexOf(COMPARE)).toBe(shown.indexOf(OTHER) + 1);
  });

  it('is left out for a crowd and for a frame with no request', () => {
    const options = { allLiked: false, allDisliked: false, canCompareOriginal: true };
    expect(labels(frameMenuEntries(3, options))).not.toContain(COMPARE);
    expect(labels(frameMenuEntries(1, { ...options, withRequest: 0 }))).not.toContain(COMPARE);
  });
});
