import { SHEET_FRAMES_MAX } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  canSheet,
  fitsCount,
  frameMenuEntries,
  sessionAction,
  trashMenuEntries,
} from './frame-menu.ts';

import { w } from '../../shared/i18n/index.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

const sheetRow = (count?: number): string =>
  `${w().web.features.frameActions.rows.contactSheet}${count === undefined ? '' : ` (${String(count)})`}`;
const whitenRow = (count: number): string =>
  `${w().web.features.frameActions.rows.whiten} (${String(count)})`;
const labels = (entries: MenuEntry[]): string[] =>
  entries.map((entry) => (typeof entry === 'string' ? '---' : 'label' in entry ? entry.label : ''));

describe('«Контактний аркуш» in the menu', () => {
  const plain = { allLiked: false, allDisliked: false };

  it('offers the sheet for two frames up to the most one sheet takes, never for one', () => {
    expect(labels(frameMenuEntries(1, plain))).not.toContain(sheetRow());
    expect(labels(frameMenuEntries(2, plain))).toContain(sheetRow(2));
    expect(fitsCount('sheet', SHEET_FRAMES_MAX)).toBe(true);
    expect(fitsCount('sheet', SHEET_FRAMES_MAX + 1)).toBe(false);
  });

  it('offers the sheet on the phone’s menu too', () => {
    expect(canSheet({})).toBe(true);
    expect(labels(frameMenuEntries(2, { ...plain, sheet: true }))).toContain(sheetRow(2));
  });

  it('leaves the sheet out of the anonymous session and of the trash', () => {
    expect(labels(frameMenuEntries(3, { ...plain, anonymous: true }))).not.toContain(sheetRow(3));
    expect(sessionAction('sheet')).toBeNull();
    expect(labels(trashMenuEntries(3))).not.toContain(sheetRow(3));
    expect(labels(trashMenuEntries(3))).not.toContain(whitenRow(3));
  });
});
