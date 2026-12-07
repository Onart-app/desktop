import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { shortcutKeys } from '../../shared/lib/index.ts';
import {
  frameMenuEntries,
  needsOneFrame,
  sessionAction,
  trashMenuEntries,
  viewAction,
} from './frame-menu.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

const values = (entries: MenuEntry[]): string[] =>
  entries.flatMap((entry) => (typeof entry !== 'string' && 'value' in entry ? [entry.value] : []));

describe('«Дублювати»', () => {
  it('heads the fourth group with the duplicate icon and Ctrl+D, and counts the frames it copies', () => {
    const entries = frameMenuEntries(1, { allLiked: false, allDisliked: false });
    const found = entries.find(
      (entry) => typeof entry !== 'string' && 'value' in entry && entry.value === 'duplicate',
    );
    expect(found).toMatchObject({
      label: w().common.duplicate,
      icon: 'duplicate',
      kbd: shortcutKeys('frame.duplicate'),
    });
    expect(shortcutKeys('frame.duplicate')).toBe('Ctrl+D');
    expect(values(entries)).toContain('duplicate');
    const group = values(entries);
    expect(group.slice(group.indexOf('duplicate'), group.indexOf('duplicate') + 2)).toEqual([
      'duplicate',
      'save',
    ]);
    expect(needsOneFrame('duplicate')).toBe(false);
  });

  it('is on the phone sheet, and hidden in the trash view and in the anonymous session', () => {
    const sheet = frameMenuEntries(1, { allLiked: false, allDisliked: false, sheet: true });
    expect(values(sheet)).toContain('duplicate');
    expect(values(trashMenuEntries(1))).not.toContain('duplicate');
    const session = frameMenuEntries(1, { allLiked: false, allDisliked: false, anonymous: true });
    expect(values(session)).not.toContain('duplicate');
    expect(sessionAction('duplicate')).toBeNull();
    expect(viewAction('duplicate', true)).toBeNull();
    expect(viewAction('duplicate', false)).toBe('duplicate');
  });
});
