import { describe, expect, it } from 'vitest';

import {
  aimAt,
  dropSlot,
  edgeBack,
  edgesOf,
  orderCall,
  placeProject,
  slotAt,
} from './project-order.ts';

import type { ProjectEntry, ProjectId } from '@onart/contracts';
import type { RowSpot } from './project-order.ts';

const id = (n: number): ProjectId => `prj_${String(n).padStart(10, '0')}`;
/** A project of the panel; `pinned` puts it in «Закріплені». */
const project = (n: number, pinned = false): ProjectEntry =>
  ({
    id: id(n),
    name: `P${String(n)}`,
    createdAt: '2026-10-17T10:00:00.000Z',
    ...(pinned ? { pinnedAt: '2026-10-18T10:00:00.000Z' } : {}),
  }) as unknown as ProjectEntry;
/** The panel's order: P1 and P2 pinned, P3 to P5 under «Колекції». */
const panel = (): ProjectEntry[] => [
  project(1, true),
  project(2, true),
  project(3),
  project(4),
  project(5),
];
const order = (entries: readonly ProjectEntry[]): string[] =>
  entries.map((entry) => `${entry.name}${entry.pinnedAt === undefined ? '' : '*'}`);

describe('slotAt', () => {
  // rows 32 high: the pinned section from 0, the second section from y 100
  const rows: RowSpot[] = [
    { id: id(1), pinned: true, middle: 16 },
    { id: id(2), pinned: true, middle: 48 },
    { id: id(3), pinned: false, middle: 136 },
    { id: id(4), pinned: false, middle: 168 },
    { id: id(5), pinned: false, middle: 200 },
  ];

  it('counts the other rows of the section whose middle is above the pointer', () => {
    expect(slotAt(rows, 100, 20, id(3))).toEqual({ pinned: true, index: 1 });
    expect(slotAt(rows, 100, 60, id(3))).toEqual({ pinned: true, index: 2 });
    expect(slotAt(rows, 100, 170, id(1))).toEqual({ pinned: false, index: 2 });
  });

  it('leaves the dragged row out of the count and puts the section by the boundary', () => {
    // dragged P4 at y 190: P3 is above it, P5 (200) is below, the dragged P4 is no row of the count
    expect(slotAt(rows, 100, 190, id(4))).toEqual({ pinned: false, index: 1 });
    expect(slotAt(rows, 100, 99, id(4)).pinned).toBe(true);
    expect(slotAt(rows, 100, 100, id(4)).pinned).toBe(false);
    // an empty section has its place too
    expect(slotAt([], 40, 10, id(1))).toEqual({ pinned: true, index: 0 });
  });
});

describe('aimAt in a list with no pinned project', () => {
  // the panel without pins: rows 32 high from y 16 (the first row's top)
  const rows: RowSpot[] = [
    { id: id(3), pinned: false, middle: 32 },
    { id: id(4), pinned: false, middle: 64 },
    { id: id(5), pinned: false, middle: 96 },
  ];
  const plain = (): ProjectEntry[] => [project(3), project(4), project(5)];
  /** The drop at height `y` of project `moved`: the order it makes and the call it sends. */
  const dropAt = (moved: ProjectId, y: number) => {
    const after = placeProject(
      plain(),
      moved,
      dropSlot(aimAt({ rows, boundary: 16 }, y, moved, false)),
    );
    return { after: order(after), call: orderCall(plain(), after, moved) };
  };

  it('aims at nothing for a small move: releasing pins nothing and sends nothing', () => {
    expect(aimAt({ rows, boundary: 16 }, 60, id(4), false).pin).toBe(false);
    expect(dropAt(id(4), 58)).toEqual({ after: ['P3', 'P4', 'P5'], call: undefined });
  });

  it('puts a project dropped on the first row first and unpinned', () => {
    expect(aimAt({ rows, boundary: 16 }, 20, id(5), false)).toEqual({
      slot: { pinned: false, index: 0 },
      pin: false,
    });
    expect(dropAt(id(5), 20)).toEqual({
      after: ['P5', 'P3', 'P4'],
      call: { id: id(5), pinned: false, before: id(3) },
    });
  });

  it('aims at the pin above the first row from the first place, so nothing moves; a drop there pins, and back under it the aim ends', () => {
    // the row stands in the same place as for a drop on the first row; only the aim differs
    expect(aimAt({ rows, boundary: 16 }, 10, id(5), false)).toEqual({
      slot: { pinned: false, index: 0 },
      pin: true,
    });
    expect(aimAt({ rows, boundary: 16 }, -40, id(5), false).pin).toBe(true);
    expect(aimAt({ rows, boundary: 16 }, 16, id(5), false).pin).toBe(false);
    expect(dropAt(id(5), 10).call).toEqual({ id: id(5), pinned: true, to: 'first' });
    expect(dropAt(id(5), -4).after).toEqual(['P5*', 'P3', 'P4']);
  });

  it('with pins, a pointer above the second section is in «Закріплені» and never aims at the pin', () => {
    // the pinned section holds P1, the second begins at 100
    const pins: RowSpot[] = [
      { id: id(1), pinned: true, middle: 30 },
      { id: id(3), pinned: false, middle: 130 },
      { id: id(5), pinned: false, middle: 170 },
    ];
    expect(aimAt({ rows: pins, boundary: 100 }, 10, id(5), true)).toEqual({
      slot: { pinned: true, index: 0 },
      pin: false,
    });
    expect(aimAt({ rows: pins, boundary: 100 }, 110, id(5), true)).toEqual({
      slot: { pinned: false, index: 0 },
      pin: false,
    });
  });
});

describe('placeProject', () => {
  it('puts a project at an index of its own section', () => {
    expect(order(placeProject(panel(), id(5), { pinned: false, index: 0 }))).toEqual([
      'P1*',
      'P2*',
      'P5',
      'P3',
      'P4',
    ]);
    expect(order(placeProject(panel(), id(1), { pinned: true, index: 1 }))).toEqual([
      'P2*',
      'P1*',
      'P3',
      'P4',
      'P5',
    ]);
  });

  it('pins a project dropped in «Закріплені» and unpins one dropped in «Колекції»', () => {
    expect(order(placeProject(panel(), id(4), { pinned: true, index: 1 }))).toEqual([
      'P1*',
      'P4*',
      'P2*',
      'P3',
      'P5',
    ]);
    expect(order(placeProject(panel(), id(1), { pinned: false, index: 1 }))).toEqual([
      'P2*',
      'P3',
      'P1',
      'P4',
      'P5',
    ]);
  });

  it('can fill an empty section', () => {
    const none = [project(3), project(4)];
    expect(order(placeProject(none, id(4), { pinned: true, index: 0 }))).toEqual(['P4*', 'P3']);
  });
});

describe('orderCall', () => {
  const dropped = (target: string, slot: Parameters<typeof placeProject>[2]) => {
    const before = panel();
    const [, , a, b, c] = before;
    const moving = { P3: a, P4: b, P5: c }[target] ?? before[0];
    return orderCall(before, placeProject(before, moving?.id ?? id(0), slot), moving?.id ?? id(0));
  };

  it('asks for the project before the row that follows it, else after the one before it, else first', () => {
    expect(dropped('P5', { pinned: false, index: 0 })).toEqual({
      id: id(5),
      pinned: false,
      before: id(3),
    });
    expect(dropped('P3', { pinned: false, index: 2 })).toEqual({
      id: id(3),
      pinned: false,
      after: id(5),
    });
    expect(orderCall([project(3)], [project(3, true)], id(3))).toEqual({
      id: id(3),
      pinned: true,
      to: 'first',
    });
  });

  it('says the section it ends in: a project dragged into «Закріплені» is pinned there', () => {
    expect(dropped('P4', { pinned: true, index: 1 })).toEqual({
      id: id(4),
      pinned: true,
      before: id(2),
    });
  });

  it('asks for nothing when the project is dropped where it was picked up', () => {
    expect(dropped('P4', { pinned: false, index: 1 })).toBeUndefined();
  });
});

describe('edgesOf and edgeBack', () => {
  it('tell the first and the last row of the project’s own section', () => {
    expect(edgesOf(panel(), id(1))).toEqual({ atFirst: true, atLast: false });
    expect(edgesOf(panel(), id(2))).toEqual({ atFirst: false, atLast: true });
    expect(edgesOf(panel(), id(3))).toEqual({ atFirst: true, atLast: false });
    expect(edgesOf(panel(), id(4))).toEqual({ atFirst: false, atLast: false });
    expect(edgesOf(panel(), id(99))).toEqual({ atFirst: false, atLast: false });
  });

  it('give the call that puts the project back after it went first or last in its section', () => {
    expect(edgeBack(panel(), id(5), 'first')).toEqual({ id: id(5), pinned: false, after: id(4) });
    expect(edgeBack(panel(), id(3), 'last')).toEqual({ id: id(3), pinned: false, before: id(4) });
    expect(edgeBack(panel(), id(2), 'first')).toEqual({ id: id(2), pinned: true, after: id(1) });
    expect(edgeBack(panel(), id(3), 'first')).toBeUndefined();
  });
});
