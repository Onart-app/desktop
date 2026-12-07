import { describe, expect, it } from 'vitest';

import { isFrameAction } from './frame-action-id.ts';
import {
  frameMenuEntries,
  needsOneFrame,
  trashMenuEntries,
  trashViewAction,
} from './frame-menu.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

const values = (entries: MenuEntry[]): string[] =>
  entries.map((entry) => (typeof entry !== 'string' && 'value' in entry ? entry.value : ''));

describe('«Відкрити в колекції»', () => {
  const base = { allLiked: false, allDisliked: false };
  const row = 'open-in-project';

  it('is offered only where the view gathers frames of several projects', () => {
    expect(values(frameMenuEntries(1, { ...base, elsewhere: true }))).toContain(row);
    expect(values(frameMenuEntries(1, base))).not.toContain(row);
    expect(values(frameMenuEntries(1, { ...base, elsewhere: false }))).not.toContain(row);
  });

  it('is for one frame: a selection of several hides it, and so does the anonymous session', () => {
    expect(values(frameMenuEntries(2, { ...base, elsewhere: true }))).not.toContain(row);
    expect(
      values(frameMenuEntries(1, { ...base, elsewhere: true, anonymous: true })),
    ).not.toContain(row);
    expect(needsOneFrame(row)).toBe(true);
  });

  it('is not in the trash, and no key stands for it', () => {
    expect(values(trashMenuEntries(1))).not.toContain(row);
    expect(trashViewAction(row)).toBeNull();
    expect(isFrameAction(row)).toBe(true);
  });
});
