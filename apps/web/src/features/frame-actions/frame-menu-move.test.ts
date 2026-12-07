import { describe, expect, it } from 'vitest';

import {
  frameMenuEntries,
  needsOneFrame,
  trashMenuEntries,
  trashViewAction,
  viewAction,
} from './frame-menu.ts';

import { w } from '../../shared/i18n/index.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

const labels = (entries: MenuEntry[]): string[] =>
  entries.map((entry) => (typeof entry === 'string' ? '---' : 'label' in entry ? entry.label : ''));

describe('«Перемістити…»', () => {
  const values = (entries: MenuEntry[]): string[] =>
    entries.flatMap((entry) =>
      typeof entry !== 'string' && 'value' in entry ? [entry.value] : [],
    );

  it('counts the frames it acts on, and works on several (it is no one-frame action)', () => {
    expect(needsOneFrame('move')).toBe(false);
    const entries = frameMenuEntries(3, { allLiked: false, allDisliked: false });
    expect(labels(entries)).toContain(`${w().web.features.frameActions.rows.move} (3)`);
  });

  it('is on the phone sheet with no keycap, and never in the trash view', () => {
    const sheet = frameMenuEntries(1, {
      allLiked: false,
      allDisliked: false,
      sheet: true,
    });
    expect(values(sheet)).toContain('move');
    expect(sheet.some((entry) => typeof entry !== 'string' && 'kbd' in entry)).toBe(false);
    expect(values(trashMenuEntries(1))).not.toContain('move');
    expect(trashViewAction('move')).toBeNull();
    expect(viewAction('move', true)).toBeNull();
    expect(viewAction('move', false)).toBe('move');
  });
});
