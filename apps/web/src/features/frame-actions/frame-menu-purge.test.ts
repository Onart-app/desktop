import { describe, expect, it } from 'vitest';

import { frameActionForKey, frameMenuEntries, viewAction } from './frame-menu.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

const trashRow = (entries: readonly MenuEntry[]): MenuEntry | undefined =>
  entries.find((entry) => typeof entry !== 'string' && 'value' in entry && entry.value === 'trash');
const options = { allLiked: false, allDisliked: false };

describe('Shift on «У кошик»', () => {
  it('gives the trash row a shifted form, the delete for good, where the device may delete for good', () => {
    expect(trashRow(frameMenuEntries(3, { ...options, canPurge: true }))).toMatchObject({
      value: 'trash',
      shifted: { danger: true },
    });
  });

  it('is not offered where the device may not delete for good, on the phone’s sheet, or in the session', () => {
    expect(trashRow(frameMenuEntries(1, options))).not.toHaveProperty('shifted');
    expect(
      trashRow(frameMenuEntries(1, { ...options, canPurge: true, sheet: true })),
    ).not.toHaveProperty('shifted');
    expect(
      trashRow(frameMenuEntries(1, { ...options, canPurge: true, anonymous: true })),
    ).not.toHaveProperty('shifted');
  });
});

describe('Shift+Del and Del as keys', () => {
  const chord = (init: { shiftKey?: boolean }) => ({
    code: 'Delete',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...init,
  });

  it('are two actions: Del trashes, Shift+Del deletes for good', () => {
    expect(frameActionForKey(chord({}))).toBe('trash');
    expect(frameActionForKey(chord({ shiftKey: true }))).toBe('purge');
  });

  it('mean «delete for good» on a live frame, and the same in the trash', () => {
    expect(viewAction('purge', false)).toBe('purge');
    expect(viewAction('purge', true)).toBe('purge');
    expect(viewAction('trash', true)).toBe('purge');
    expect(viewAction('trash', false)).toBe('trash');
  });

  it('are Del’s act where the device may not delete for good, and in the session (Shift changes nothing)', () => {
    expect(viewAction('purge', false, false)).toBe('trash');
  });
});
