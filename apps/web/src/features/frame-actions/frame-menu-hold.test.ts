import { describe, expect, it } from 'vitest';

import { frameMenuEntries, trashMenuEntries } from './frame-menu.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

/** The ids of the rows of a menu (folders open into their rows). */
function valuesOf(entries: readonly MenuEntry[]): string[] {
  return entries.flatMap((entry) => {
    if (typeof entry === 'string' || !('value' in entry)) {
      return [];
    }
    return [entry.value, ...('children' in entry ? valuesOf(entry.children ?? []) : [])];
  });
}

const BASE = { allLiked: false, allDisliked: false, canPurge: true };

describe('the frame menu while the studio would refuse an act', () => {
  it('leaves out trash, move and delete for a frame a job reads, but keeps the copy', () => {
    const rows = valuesOf(frameMenuEntries(1, { ...BASE, held: 'in-use' }));
    expect(rows).not.toContain('trash');
    expect(rows).not.toContain('move');
    expect(rows).toContain('duplicate');
    expect(valuesOf(trashMenuEntries(1, { held: 'in-use' }))).not.toContain('purge');
  });

  it('leaves out every write, a copy of the frame too, while the gallery moves', () => {
    const rows = valuesOf(frameMenuEntries(1, { ...BASE, held: 'moving' }));
    for (const gone of ['trash', 'move', 'duplicate']) {
      expect(rows).not.toContain(gone);
    }
    expect(valuesOf(frameMenuEntries(1, BASE))).toEqual(expect.arrayContaining(['trash', 'move']));
  });

  it('leaves out the prompt and seed copies on a page with no clipboard', () => {
    const rows = valuesOf(frameMenuEntries(1, { ...BASE, canCopyText: false }));
    expect(rows).not.toContain('copy-prompt');
    expect(rows).not.toContain('copy-seed');
    expect(valuesOf(trashMenuEntries(1, { canCopyText: false }))).not.toContain('copy-prompt');
  });
});

describe('the frame menu while the parameters panel would refuse a press', () => {
  it('leaves out «У референси» when the panel takes no more, «Промт із зображення» while the assistant works, and the parameters before the models are read', () => {
    const rows = valuesOf(
      frameMenuEntries(1, { ...BASE, canRef: false, canDescribe: false, canParams: false }),
    );
    for (const gone of ['ref', 'describe', 'params']) {
      expect(rows).not.toContain(gone);
    }
    const free = valuesOf(frameMenuEntries(1, BASE));
    for (const kept of ['ref', 'describe', 'params']) {
      expect(free).toContain(kept);
    }
    expect(valuesOf(trashMenuEntries(1, { canParams: false }))).not.toContain('params');
  });
});
