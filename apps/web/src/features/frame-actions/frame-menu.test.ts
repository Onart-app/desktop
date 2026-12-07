import { describe, expect, it } from 'vitest';

import { isFrameAction } from './frame-action-id.ts';
import {
  compareLabel,
  fitsCount,
  frameActionForKey,
  frameMenuEntries,
  requestlessAction,
  splitUpscalable,
  needsOneFrame,
  trashMenuEntries,
  trashViewAction,
} from './frame-menu.ts';

import { shortcutKeys } from '../../shared/lib/index.ts';
import { flatMenu, menuLabels } from '../../testing/menu-flat.ts';

import type { KeyPress } from '../../shared/lib/index.ts';
import type { MenuEntry } from '../../shared/ui/index.ts';

const chord = (code: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  code,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

const plain = { allLiked: false, allDisliked: false };

type Row = Extract<MenuEntry, { value: string }>;

/** The rows of a menu, folders' rows included, in order. */
const rowsOf = (entries: MenuEntry[]): Row[] =>
  flatMenu(entries).filter((entry): entry is Row => typeof entry !== 'string' && 'value' in entry);

/** The action ids of a menu's rows. */
const values = (entries: MenuEntry[]): string[] => rowsOf(entries).map((entry) => entry.value);

describe('frameMenuEntries on the phone sheet', () => {
  it('drops every key, the select-all and reveal rows, and leaves no double divider (a finger selects by a long press)', () => {
    const entries = frameMenuEntries(1, { ...plain, sheet: true });
    expect(values(entries)).toContain('trash');
    expect(values(entries)).not.toContain('select-all');
    expect(values(entries)).not.toContain('reveal');
    expect(flatMenu(entries).some((entry) => typeof entry !== 'string' && 'kbd' in entry)).toBe(
      false,
    );
    expect(
      menuLabels(entries).filter((label, i, all) => label === '---' && all[i - 1] === '---'),
    ).toEqual([]);
  });

  it('keeps the keys on the desktop menu', () => {
    const entries = frameMenuEntries(2, plain);
    expect(flatMenu(entries).some((entry) => typeof entry !== 'string' && 'kbd' in entry)).toBe(
      true,
    );
  });
});

describe('the comment row', () => {
  const row = (entries: MenuEntry[]) => rowsOf(entries).find((entry) => entry.value === 'comment');

  it('is a live row for one frame, hidden over several, and on the sheet with no keycap', () => {
    expect(row(frameMenuEntries(1, plain))).toMatchObject({ kbd: shortcutKeys('frame.comment') });
    expect(row(frameMenuEntries(1, plain))).not.toHaveProperty('disabled');
    expect(row(frameMenuEntries(3, plain))).toBeUndefined();
    expect(row(frameMenuEntries(1, { ...plain, sheet: true }))).not.toHaveProperty('kbd');
    expect(row(frameMenuEntries(1, { ...plain, sheet: true }))).toBeDefined();
  });
});

describe('frameMenuEntries, rows that cannot work', () => {
  it("drops detail where the frame's model cannot (canDetail false)", () => {
    expect(values(frameMenuEntries(1, { ...plain, canDetail: true }))).toContain('detail');
    expect(values(frameMenuEntries(1, { ...plain, canDetail: false }))).not.toContain('detail');
    expect(values(frameMenuEntries(1, { ...plain, sheet: true, canDetail: false }))).not.toContain(
      'detail',
    );
  });
});

describe('frameMenuEntries', () => {
  it('puts the copies and the order rows in folders, each drawn only with a row inside', () => {
    const folder = (entries: MenuEntry[], value: string) =>
      entries.find(
        (entry) => typeof entry !== 'string' && 'value' in entry && entry.value === value,
      );
    const entries = frameMenuEntries(1, { ...plain, canOrder: true });
    const children = (value: string): string[] => {
      const one = folder(entries, value);
      const rows =
        one !== undefined && typeof one !== 'string' && 'children' in one ? one.children : [];
      return rows.flatMap((row) => (typeof row !== 'string' && 'value' in row ? [row.value] : []));
    };
    expect(children('copy')).toEqual(['copy-image', 'copy-prompt', 'copy-seed']);
    expect(children('order')).toEqual(['to-start', 'to-end']);
    expect(folder(frameMenuEntries(1, plain), 'order')).toBeUndefined();
    expect(folder(frameMenuEntries(3, plain), 'copy')).toBeUndefined();
  });

  it('over several frames keeps only the rows the selection fits, as the count rule says', () => {
    for (const count of [2, 3, 5]) {
      const shown = values(frameMenuEntries(count, { ...plain, canOrder: true }));
      expect(shown.length).toBeGreaterThan(5);
      for (const value of shown) {
        if (isFrameAction(value))
          expect(fitsCount(value, count), `${value} for ${String(count)}`).toBe(true);
      }
    }
    expect(values(frameMenuEntries(3, plain))).not.toContain('comment');
    expect(values(frameMenuEntries(1, plain))).toContain('comment');
  });
});

describe('frameActionForKey', () => {
  it.each([
    ['Space', {}, 'open'],
    ['KeyR', {}, 'ref'],
    ['Delete', {}, 'trash'],
    ['Delete', { shiftKey: true }, 'purge'],
    ['KeyC', { ctrlKey: true }, 'copy-image'],
    ['KeyC', { metaKey: true }, 'copy-image'],
    ['KeyC', { ctrlKey: true, shiftKey: true }, 'copy-prompt'],
  ] as const)('%s %j is %s', (code, mods, action) => {
    expect(frameActionForKey(chord(code, mods))).toBe(action);
  });

  it('ignores keys with the wrong modifiers and keys that mean nothing here', () => {
    expect(frameActionForKey(chord('KeyR', { ctrlKey: true }))).toBeNull();
    expect(frameActionForKey(chord('KeyP', { shiftKey: true }))).toBeNull();
    expect(frameActionForKey(chord('KeyZ'))).toBeNull();
    expect(frameActionForKey(chord('Escape'))).toBeNull();
  });
});

describe('open by the number of frames', () => {
  it('is there for one frame, reads «compare» for two, and is gone for more', () => {
    expect(values(frameMenuEntries(1, plain))).toContain('open');
    expect(menuLabels(frameMenuEntries(2, plain))).toContain(compareLabel());
    expect(values(frameMenuEntries(2, plain))).toContain('open');
    expect(values(frameMenuEntries(3, plain))).not.toContain('open');
    expect(menuLabels(trashMenuEntries(2))).toContain(compareLabel());
    expect(menuLabels(trashMenuEntries(3))).not.toContain(compareLabel());
  });

  it('runs on one or two frames; a one-frame action still refuses two', () => {
    expect([1, 2, 3].map((count) => fitsCount('open', count))).toEqual([true, true, false]);
    expect(fitsCount('prompt', 2)).toBe(false);
    expect(fitsCount('trash', 5)).toBe(true);
    expect(needsOneFrame('copy-image')).toBe(true);
    expect(needsOneFrame('ref')).toBe(false);
  });
});

describe('needsOneFrame and isFrameAction', () => {
  it('recognises the ids a menu hands back', () => {
    expect(isFrameAction('copy-seed')).toBe(true);
    expect(isFrameAction('copy-image')).toBe(true);
    expect(isFrameAction('nonsense')).toBe(false);
  });
});

/** The rows that have no key: the seed's, the ones that open a page, a list or a second menu. */
const KEYLESS: ReadonlySet<string> = new Set([
  'copy-seed',
  'other-model',
  'collect',
  'uncollect',
  'whiten',
  'clean',
  'upscale-to',
  'detail-areas',
  'crop',
]);

describe('the keycaps of the menu', () => {
  /** The list id of a menu row: the frame actions are `frame.<id>`, opening and selecting are the gallery's. */
  const listId = (value: string): string =>
    value === 'open' || value === 'select-all' ? `gallery.${value}` : `frame.${value}`;

  it('are the shortcuts list, row for row (a liked frame and all of them)', () => {
    for (const liked of [false, true]) {
      const rows = rowsOf(
        frameMenuEntries(1, { allLiked: liked, allDisliked: !liked, canOrder: true }),
      );
      expect(rows.length).toBeGreaterThan(10);
      for (const row of rows) {
        if (row.children !== undefined || KEYLESS.has(row.value)) {
          // the seed has a row and no key, nor have the rows that open a page or a list of collections
          expect(row).not.toHaveProperty('kbd');
        } else {
          expect(row.kbd, row.value).toBe(shortcutKeys(listId(row.value)));
        }
      }
    }
  });
});

describe('copy the picture', () => {
  it('is hidden over several frames (one picture per clipboard write) and where the page has no clipboard', () => {
    expect(values(frameMenuEntries(3, plain))).not.toContain('copy-image');
    expect(values(frameMenuEntries(1, { ...plain, canCopyImage: false }))).not.toContain(
      'copy-image',
    );
    expect(values(trashMenuEntries(1, { canCopyImage: false }))).not.toContain('copy-image');
  });

  it('is in the trash menu too (looking is allowed there)', () => {
    expect(values(trashMenuEntries(1))).toContain('copy-image');
    expect(trashViewAction('copy-image')).toBe('copy-image');
  });
});

describe('a frame with no request (imported, or made by a procedure)', () => {
  it('loses exactly the rows that need a request, in the menu and in the trash menu', () => {
    const generated = values(frameMenuEntries(1, plain));
    const imported = values(frameMenuEntries(1, { ...plain, withRequest: 0 }));
    // the «Деталізувати» folder is drawn only with a row inside: with both its rows gone it goes too
    for (const value of generated.filter((one) => one !== 'detailing')) {
      expect(imported.includes(value), value).toBe(
        !isFrameAction(value) || requestlessAction(value) !== null,
      );
    }
    expect(imported).not.toContain('detailing');
    const needsRequest = (value: string): boolean =>
      isFrameAction(value) && requestlessAction(value) === null;
    expect(generated.some(needsRequest)).toBe(true);
    const trashed = values(trashMenuEntries(1));
    const trash = values(trashMenuEntries(1, { withRequest: 0 }));
    for (const value of trashed) {
      expect(trash.includes(value), value).toBe(!needsRequest(value));
    }
    expect(trashed.some(needsRequest)).toBe(true);
  });
});

describe('upscale', () => {
  it('is hidden on a frame that is big enough already (canUpscale false)', () => {
    expect(values(frameMenuEntries(1, plain))).toContain('upscale');
    expect(values(frameMenuEntries(1, { ...plain, canUpscale: false }))).not.toContain('upscale');
  });

  it('runs on a crowd, leaving out the frames big enough already and counting them', () => {
    expect(fitsCount('upscale', 3)).toBe(true);
    const sizes: Record<string, { width: number; height: number }> = {
      a: { width: 1024, height: 768 },
      b: { width: 2048, height: 1024 },
      c: { width: 4000, height: 3000 },
    };
    // `d` has no size known yet: the studio decides
    expect(splitUpscalable(['a', 'b', 'c', 'd'], (id) => sizes[id])).toEqual({
      fit: ['a', 'd'],
      skipped: 2,
    });
  });
});
