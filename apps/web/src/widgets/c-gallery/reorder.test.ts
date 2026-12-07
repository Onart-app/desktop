import { describe, expect, it } from 'vitest';

import { OPTIONS } from './layout-fixtures.ts';
import { findTile, layoutFlow, tileAt } from './layout.ts';
import {
  canOrderAny,
  edgeCalls,
  frozen,
  grown,
  holdsPlace,
  orderCall,
  placed,
  placeOver,
  PLACE_HOLD_DISTANCE,
  sideOf,
} from './reorder.ts';

import type { FrameId, ImportSummary, TurnSummary } from '@onart/contracts';
import type { FrameEntry, GalleryEntry, GallerySection, PendingEntry } from './sections.ts';

/** A frame tile of a section: only what the placement reads. */
const frame = (id: string, section = 'all'): FrameEntry =>
  ({ kind: 'frame', key: `${section}:${id}`, id: id as FrameId }) as unknown as FrameEntry;
const pending = (section = 'all'): PendingEntry =>
  ({ kind: 'pending', key: `${section}:trn_1` }) as unknown as PendingEntry;
const section = (
  key: string,
  entries: GalleryEntry[],
  extra: Partial<GallerySection> = {},
): GallerySection => ({ key, entries, notes: [], ...extra });
const keysOf = (sections: readonly GallerySection[], key = 'all'): string[] =>
  (sections.find((one) => one.key === key)?.entries ?? []).map((entry) => entry.key);
const ids = (...list: string[]): ReadonlySet<FrameId> => new Set(list as FrameId[]);

const plain = (): GallerySection[] => [
  section('all', [pending(), frame('a'), frame('b'), frame('c'), frame('d'), frame('e')]),
];

describe('sideOf', () => {
  it('puts the block before a tile over its left half and after it over its right half', () => {
    expect(sideOf(110, 100, 80)).toBe('before');
    expect(sideOf(139, 100, 80)).toBe('before');
    expect(sideOf(140, 100, 80)).toBe('after');
    expect(sideOf(179, 100, 80)).toBe('after');
  });
});

describe('placeOver', () => {
  const hit = { key: 'all:d', left: 100, width: 80 };

  it('gives the side of the tile the pointer is on', () => {
    expect(placeOver(plain(), ids('a'), 'all:a', { ...hit, x: 120 })).toEqual({
      sectionKey: 'all',
      anchorKey: 'all:d',
      side: 'before',
    });
    expect(placeOver(plain(), ids('a'), 'all:a', { ...hit, x: 170 })?.side).toBe('after');
  });

  it('is no place over a carried frame, a pending stack or a tile that is not listed', () => {
    expect(placeOver(plain(), ids('a', 'd'), 'all:a', { ...hit, x: 120 })).toBeUndefined();
    expect(
      placeOver(plain(), ids('a'), 'all:a', { ...hit, key: 'all:trn_1', x: 120 }),
    ).toBeUndefined();
    expect(
      placeOver(plain(), ids('a'), 'all:a', { ...hit, key: 'all:zzz', x: 120 }),
    ).toBeUndefined();
  });

  it('keeps a request’s frames inside their group and leaves an upload’s group alone', () => {
    const sections = [
      section('trn_1', [frame('a', 'trn_1'), frame('b', 'trn_1')], { turn: {} as TurnSummary }),
      section('trn_2', [frame('c', 'trn_2'), frame('d', 'trn_2')], { turn: {} as TurnSummary }),
      section('upl_1', [frame('e', 'upl_1'), frame('f', 'upl_1')], { upload: {} as ImportSummary }),
    ];
    const over = (key: string, grabbed: string) =>
      placeOver(sections, ids('a'), grabbed, { key, left: 0, width: 10, x: 1 });
    expect(over('trn_1:b', 'trn_1:a')?.sectionKey).toBe('trn_1');
    // another group, and an upload’s group, are no targets
    expect(over('trn_2:c', 'trn_1:a')).toBeUndefined();
    expect(over('upl_1:e', 'trn_1:a')).toBeUndefined();
    // a drag that began in an upload’s group reorders nothing
    expect(
      placeOver(sections, ids('e'), 'upl_1:e', { key: 'upl_1:f', left: 0, width: 10, x: 1 }),
    ).toBeUndefined();
  });
});

describe('placed', () => {
  it('puts a block before or after the anchor, the block keeping its order and the pending stack its place', () => {
    const before = placed(plain(), ids('e', 'b'), {
      sectionKey: 'all',
      anchorKey: 'all:d',
      side: 'before',
    });
    expect(keysOf(before)).toEqual(['all:trn_1', 'all:a', 'all:c', 'all:b', 'all:e', 'all:d']);
    const after = placed(plain(), ids('a'), {
      sectionKey: 'all',
      anchorKey: 'all:d',
      side: 'after',
    });
    expect(keysOf(after)).toEqual(['all:trn_1', 'all:b', 'all:c', 'all:d', 'all:a', 'all:e']);
  });

  it('moves only the carried frames of the anchor’s section', () => {
    const sections = [
      section('trn_1', [frame('a', 'trn_1'), frame('b', 'trn_1')], { turn: {} as TurnSummary }),
      section('trn_2', [frame('a', 'trn_2'), frame('c', 'trn_2')], { turn: {} as TurnSummary }),
    ];
    const next = placed(sections, ids('a'), {
      sectionKey: 'trn_2',
      anchorKey: 'trn_2:c',
      side: 'after',
    });
    expect(keysOf(next, 'trn_1')).toEqual(['trn_1:a', 'trn_1:b']);
    expect(keysOf(next, 'trn_2')).toEqual(['trn_2:c', 'trn_2:a']);
  });
});

describe('orderCall', () => {
  it('asks for the block before or after the anchor’s frame', () => {
    const next = { sectionKey: 'all', anchorKey: 'all:d', side: 'after' as const };
    expect(orderCall(plain(), ids('e', 'b'), next)).toEqual({ frameIds: ['b', 'e'], after: 'd' });
    expect(orderCall(plain(), ids('a'), { ...next, side: 'before' })).toEqual({
      frameIds: ['a'],
      before: 'd',
    });
  });

  it('asks for nothing when the block is there already', () => {
    expect(
      orderCall(plain(), ids('a'), { sectionKey: 'all', anchorKey: 'all:b', side: 'before' }),
    ).toBeUndefined();
    expect(
      orderCall(plain(), ids('c'), { sectionKey: 'all', anchorKey: 'all:b', side: 'after' }),
    ).toBeUndefined();
  });
});

describe('frozen', () => {
  it('keeps the order and the sections of the snapshot with the entries the studio has now', () => {
    const snapshot = plain();
    const liveB = { ...frame('b'), vote: 'like' } as FrameEntry;
    const live = [section('all', [frame('z'), frame('a'), liveB, frame('c')])];
    const now = frozen(snapshot, live);
    expect(keysOf(now)).toEqual(keysOf(snapshot));
    expect(now[0]?.entries[2]).toBe(liveB);
  });
});

describe('grown', () => {
  it('adds the entries a later page brought at the end of the flow, in their sections, and nothing that came elsewhere', () => {
    const snapshot = [section('t1', [frame('a', 't1'), frame('b', 't1')])];
    const live = [
      section('t0', [frame('new', 't0')]),
      section('t1', [frame('a', 't1'), frame('b', 't1'), frame('c', 't1')]),
      section('t2', [frame('d', 't2')]),
    ];
    const now = grown(snapshot, live);
    expect(keysOf(now, 't1')).toEqual(['t1:a', 't1:b', 't1:c']);
    expect(keysOf(now, 't2')).toEqual(['t2:d']);
    expect(now.map((one) => one.key)).toEqual(['t1', 't2']);
  });

  it('finds the end when the snapshot’s last entry is gone, and is the same array when nothing follows', () => {
    const snapshot = [section('all', [frame('a'), frame('b')])];
    expect(grown(snapshot, [section('all', [frame('a')])])).toBe(snapshot);
    const live = [section('all', [frame('a'), frame('c')])];
    expect(keysOf(grown(snapshot, live))).toEqual(['all:a', 'all:b', 'all:c']);
  });
});

describe('edgeCalls', () => {
  const grouped = (): GallerySection[] => [
    section('trn_1', [frame('a', 'trn_1'), frame('b', 'trn_1'), frame('c', 'trn_1')], {
      turn: {} as TurnSummary,
    }),
    section('trn_2', [frame('d', 'trn_2'), frame('e', 'trn_2')], { turn: {} as TurnSummary }),
    section('upl_1', [frame('f', 'upl_1')], { upload: {} as ImportSummary }),
  ];

  it('makes one call per group that holds a selected frame: before the group’s first frame, after its last', () => {
    expect(edgeCalls(grouped(), ids('c', 'e', 'f'), 'first')).toEqual([
      { call: { frameIds: ['c'], before: 'a' }, was: ['a', 'b', 'c'] },
      { call: { frameIds: ['e'], before: 'd' }, was: ['d', 'e'] },
    ]);
    expect(edgeCalls(grouped(), ids('a', 'd'), 'last')).toEqual([
      { call: { frameIds: ['a'], after: 'c' }, was: ['a', 'b', 'c'] },
      { call: { frameIds: ['d'], after: 'e' }, was: ['d', 'e'] },
    ]);
  });

  it('skips a group whose block is at that end already or that holds nothing else', () => {
    expect(edgeCalls(grouped(), ids('a', 'b'), 'first')).toEqual([]);
    expect(edgeCalls(grouped(), ids('d', 'e'), 'last')).toEqual([]);
  });
});

describe('the aim on the layout on screen', () => {
  const flowOf = (sections: readonly GallerySection[]) =>
    layoutFlow(
      sections.map((one) => ({
        key: one.key,
        entries: one.entries.map((entry) => ({ key: entry.key, aspect: 1, item: entry })),
      })),
      OPTIONS,
    );
  const listed = (): GallerySection[] => [
    section('all', [frame('a'), frame('b'), frame('c'), frame('d'), frame('e'), frame('f')]),
  ];

  it('finds the tile drawn under the pointer once the block has moved, where the first layout finds another', () => {
    const start = listed();
    const shown = placed(start, ids('a'), { sectionKey: 'all', anchorKey: 'all:f', side: 'after' });
    // the centre of c as drawn now (a has left the front of the row, c stands one tile further left)
    const drawn = findTile(flowOf(shown), 'all:c');
    if (drawn === undefined) {
      throw new Error('no tile');
    }
    const x = drawn.place.left + drawn.place.width / 2;
    const y = drawn.row.top + drawn.row.height / 2;

    const onScreen = tileAt(flowOf(shown), x, y);
    expect(onScreen?.place.key).toBe('all:c');
    expect(tileAt(flowOf(start), x, y)?.place.key).not.toBe('all:c');
    expect(
      placeOver(shown, ids('a'), 'all:a', {
        key: 'all:c',
        left: drawn.place.left,
        width: drawn.place.width,
        x: x + 1,
      }),
    ).toEqual({ sectionKey: 'all', anchorKey: 'all:c', side: 'after' });
  });
});

describe('holdsPlace', () => {
  it('holds a place while the pointer is within the distance of where it was taken, and lets go past it', () => {
    const at = { x: 100, y: 100 };
    expect(holdsPlace(at, { x: 100 + PLACE_HOLD_DISTANCE - 1, y: 100 })).toBe(true);
    expect(holdsPlace(at, { x: 100, y: 100 + PLACE_HOLD_DISTANCE })).toBe(false);
    expect(holdsPlace(null, at)).toBe(false);
  });
});

describe('canOrderAny', () => {
  it('says whether a selected frame sits in a section with an order of its own (an upload group has none)', () => {
    const mixed = [
      section('all', [frame('a')]),
      section('upl_1', [frame('u', 'upl_1')], { upload: {} as ImportSummary }),
    ];
    expect(canOrderAny(mixed, ids('a'))).toBe(true);
    expect(canOrderAny(mixed, ids('a', 'u'))).toBe(true);
    expect(canOrderAny(mixed, ids('u'))).toBe(false);
    expect(canOrderAny(mixed, ids())).toBe(false);
  });
});
