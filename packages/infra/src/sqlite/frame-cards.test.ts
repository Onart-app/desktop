import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteFrames } from './frame-repository.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Frame, FrameId, GeneratedFrame, ProjectId } from '@onart/contracts';
import type { Clock, FrameRepository } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-11-02T12:00:00.000Z') };
const AT = '2026-11-02T12:00:00.000Z';
const A = 'prj_aaaaaaaaaa';
const B = 'prj_bbbbbbbbbb';
const idOf = (n: number): FrameId => `frm_${String(n).padStart(10, '0')}`;

let dir: string;
let database: StudioDatabase;
let frames: FrameRepository;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-cards-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  for (const [id, letter] of [
    [A, 'a'],
    [B, 'b'],
  ] as const) {
    makeSqliteProjects(database.db).insert({
      id,
      slug: letter,
      name: letter,
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows(`E:\\${letter}`),
      createdAt: AT,
    });
    makeSqliteThreads(database.db).insert({
      id: `thr_${letter.repeat(10)}`,
      projectId: id,
      slug: 'main',
      createdAt: AT,
    });
  }
  frames = makeSqliteFrames(database.db);
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A generated frame of project A's thread; the files are named by `n`, so no two share a name. */
const frameOf = (n: number, over: Partial<GeneratedFrame> = {}): Frame => ({
  ...{ status: 'active', origin: 'generated', author: 'user', model: 'stub', mode: 'edit' },
  id: idOf(n),
  key: String(n).padStart(64, '0'),
  projectId: A,
  threadId: 'thr_aaaaaaaaaa',
  turnId: `trn_${String(n).padStart(10, '0')}`,
  jobId: 'job_aaaaaaaaaa',
  imageSha256: 'd'.repeat(64),
  width: 640,
  height: 480,
  transparent: false,
  parentId: null,
  warnings: [],
  createdAt: AT,
  adapterVersion: '1',
  engineVersion: 'stub 1',
  profile: 'standard',
  prompt: 'a',
  promptResolved: 'a',
  negative: '',
  seed: n,
  steps: 4,
  cfg: 2,
  refs: [],
  loras: [],
  timings: { queueMs: 1, runMs: 1 },
  files: {
    image: pathPairFromWindows(`E:\\a\\f${String(n)}.png`),
    sidecar: pathPairFromWindows(`E:\\a\\f${String(n)}.json`),
  },
  ...over,
});

const read = (n: number): Frame => {
  const frame = frames.findById(idOf(n));
  if (frame === undefined) {
    throw new Error(`No frame ${String(n)}`);
  }
  return frame;
};

const MARKS = { vote: 'like', favorite: true, comment: 'keep' } as const;

/** Frame 1 and 2 are cards of their own; frame 1 carries the user's marks. */
const twoCards = (): void => {
  frames.insert(frameOf(1));
  frames.insert(frameOf(2));
  frames.update({ ...read(1), ...MARKS });
};

describe('FrameRepository cards', () => {
  it('reads a frame that is its own card, its main and alone exactly as before', () => {
    twoCards();

    const frame = read(1);

    expect(frame).not.toHaveProperty('cardId');
    expect(frame).not.toHaveProperty('main');
    expect(frame).not.toHaveProperty('versionCount');
    expect(frames.versionsOf(idOf(1))).toEqual([frame]);
  });

  it('hands the place and the marks to a new main, and takes them from the one it replaces', () => {
    twoCards();

    frames.insert(frameOf(3, { cardId: idOf(1), parentId: idOf(1) }));

    expect(read(3)).toMatchObject({ cardId: idOf(1), versionCount: 2, ...MARKS });
    expect(read(3)).not.toHaveProperty('main');
    const old = read(1);
    expect(old).toMatchObject({ main: false, versionCount: 2, comment: null });
    expect(old).not.toHaveProperty('vote');
    expect(old).not.toHaveProperty('favorite');
    // the card kept its place: frame 2 is still the first tile, the card the second
    expect(frames.listOrder(A)).toEqual([
      { id: idOf(2), position: 2 },
      { id: idOf(3), position: 1 },
    ]);
  });

  it('stores a version beside the main with no mark and no place, and refuses a card with no main', () => {
    twoCards();

    frames.insert(frameOf(3, { cardId: idOf(1), vote: 'dislike' }), { asMain: false });

    expect(read(3)).toMatchObject({ cardId: idOf(1), main: false, versionCount: 2 });
    expect(read(3)).not.toHaveProperty('vote');
    expect(read(1)).toMatchObject(MARKS);
    expect(() => {
      frames.insert(frameOf(4, { cardId: idOf(8) }), { asMain: false });
    }).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }) as Error);
    expect(frames.findById(idOf(4))).toBeUndefined();
  });

  it('leaves the old main as it was when the insert fails', () => {
    twoCards();
    frames.insert(frameOf(3, { cardId: idOf(1) }));

    expect(() => {
      frames.insert(frameOf(4, { cardId: idOf(1), files: frameOf(3).files }));
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }) as Error);

    expect(read(3)).toMatchObject(MARKS);
    expect(read(3)).not.toHaveProperty('main');
    expect(frames.findById(idOf(4))).toBeUndefined();
  });

  it('passes the main back and forth with its marks, naming the one it replaced', () => {
    twoCards();
    frames.insert(frameOf(3, { cardId: idOf(1) }));

    expect(frames.setMain(idOf(1))).toBe(idOf(3));

    expect(read(1)).toMatchObject(MARKS);
    expect(read(1)).not.toHaveProperty('main');
    expect(read(3)).toMatchObject({ main: false, comment: null });
    expect(frames.listOrder(A)).toEqual([
      { id: idOf(2), position: 2 },
      { id: idOf(1), position: 1 },
    ]);
    expect(frames.setMain(idOf(1))).toBe(idOf(1));
    expect(() => frames.setMain(idOf(7))).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND' }) as Error,
    );
  });

  it('never writes the card of a frame from a snapshot of it', () => {
    twoCards();
    frames.insert(frameOf(3, { cardId: idOf(1) }));
    const snapshot = read(3);

    frames.update({ ...snapshot, main: false, cardId: idOf(2), versionCount: 7, comment: 'new' });

    expect(read(3)).toMatchObject({ cardId: idOf(1), comment: 'new', versionCount: 2 });
    expect(read(3)).not.toHaveProperty('main');
    expect(database.db.prepare('SELECT data FROM frames WHERE id = ?').get(idOf(3))?.data).toEqual(
      expect.not.stringContaining('versionCount'),
    );
  });

  it('lists every row by default and the mains only when asked, a lone deleted version in the trash too', () => {
    twoCards();
    frames.insert(frameOf(3, { cardId: idOf(1) }));
    frames.insert(frameOf(4, { cardId: idOf(1) }), { asMain: false });
    frames.insert(frameOf(5, { cardId: idOf(2) }), { asMain: false });
    const idsOf = (filter: Parameters<FrameRepository['list']>[0]): FrameId[] =>
      frames.list({ projectId: A, ...filter }).items.map((frame) => frame.id);
    // the first card is trashed whole (every row marked), version 5 of the second card alone
    for (const n of [1, 3, 4]) {
      frames.update({
        ...read(n),
        status: 'trashed',
        trashedFrom: { path: `f${String(n)}.png`, card: true },
      });
    }
    frames.update({ ...read(5), status: 'trashed', trashedFrom: { path: 'f5.png' } });

    expect(idsOf({ status: 'active' })).toEqual([idOf(2)]);
    expect(idsOf({ status: 'trashed' }).toSorted()).toEqual([1, 3, 4, 5].map(idOf));
    expect(idsOf({ status: 'trashed', versions: 'main' }).toSorted()).toEqual([3, 5].map(idOf));
    expect(idsOf({ versions: 'main' }).toSorted()).toEqual([2, 3, 5].map(idOf));
    expect(frames.listOrder(A)).toEqual([{ id: idOf(2), position: 2 }]);
    // a card in the trash keeps its badge: the count is of the rows trashed with it
    expect(read(3)).toMatchObject({ versionCount: 3 });
  });

  it('counts on a trash tile only what restores with it: a version trashed alone is alone', () => {
    twoCards();
    for (const n of [3, 4, 5]) {
      frames.insert(frameOf(n, { cardId: idOf(1) }), { asMain: false });
    }
    for (const n of [3, 4]) {
      frames.update({ ...read(n), status: 'trashed', trashedFrom: { path: `f${String(n)}.png` } });
    }
    expect(read(3)).not.toHaveProperty('versionCount');
    expect(read(4)).not.toHaveProperty('versionCount');

    for (const n of [1, 5]) {
      frames.update({
        ...read(n),
        status: 'trashed',
        trashedFrom: { path: `f${String(n)}.png`, card: true },
      });
    }

    expect(read(1)).toMatchObject({ versionCount: 2 });
    expect(read(3)).not.toHaveProperty('versionCount');
  });

  it('gives a tile to a version trashed with its card whose main is not in the trash: nothing lies there unseen', () => {
    twoCards();
    frames.insert(frameOf(3, { cardId: idOf(1) }), { asMain: false });
    // the whole card's trash failed before its main went: the version is marked, the main is still active
    frames.update({ ...read(3), status: 'trashed', trashedFrom: { path: 'f3.png', card: true } });
    const trash = (): FrameId[] =>
      frames
        .list({ projectId: A, status: 'trashed', versions: 'main' })
        .items.map((frame) => frame.id);

    expect(trash()).toEqual([idOf(3)]);

    // the retry takes the main: the card folds under it again
    frames.update({ ...read(1), status: 'trashed', trashedFrom: { path: 'f1.png', card: true } });
    expect(trash()).toEqual([idOf(1)]);
  });

  it('takes a version out of its card into a card of its own, first in the project, and refuses an unknown frame', () => {
    twoCards();
    frames.insert(frameOf(3, { cardId: idOf(1) }));

    frames.leaveCard(idOf(1), 'crd_aaaaaaaaaa');

    expect(read(1)).toMatchObject({ cardId: 'crd_aaaaaaaaaa' });
    expect(read(1)).not.toHaveProperty('main');
    expect(frames.listOrder(A)[0]).toEqual({ id: idOf(1), position: 3 });
    expect(frames.versionsOf(idOf(1)).map((frame) => frame.id)).toEqual([idOf(3)]);
    expect(frames.versionsOf('crd_aaaaaaaaaa').map((frame) => frame.id)).toEqual([idOf(1)]);
    expect(() => {
      frames.leaveCard(idOf(9), 'crd_bbbbbbbbbb');
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);
  });

  it('moves a main to the first place of the other project and leaves a version without one', () => {
    twoCards();
    frames.insert(frameOf(3, { cardId: idOf(1) }));
    const moved = (n: number, to: ProjectId): Frame => ({
      ...read(n),
      projectId: to,
      threadId: 'thr_bbbbbbbbbb',
      files: {
        image: pathPairFromWindows(`E:\\b\\f${String(n)}.png`),
        sidecar: pathPairFromWindows(`E:\\b\\f${String(n)}.json`),
      },
    });

    frames.relocate(moved(3, B));
    frames.relocate(moved(1, B));

    expect(frames.listOrder(B)).toEqual([{ id: idOf(3), position: 1 }]);
    expect(read(1)).toMatchObject({ main: false, projectId: B });
  });
});

describe('FrameRepository trash order', () => {
  const trash = (n: number, at: number | undefined, card = false): void => {
    frames.update({
      ...read(n),
      status: 'trashed',
      ...(at === undefined ? {} : { trashedAt: at }),
      trashedFrom: { path: `f${String(n)}.png`, ...(card ? { card: true as const } : {}) },
    });
  };
  const listed = (filter: Parameters<FrameRepository['list']>[0] = {}): FrameId[] =>
    frames.list({ status: 'trashed', ...filter }).items.map((frame) => frame.id);

  it('lists the trash by when its frames entered it, not by when they were made', () => {
    for (const n of [1, 2, 3, 4]) {
      frames.insert(frameOf(n));
    }
    trash(3, 1000);
    trash(1, 3000);
    trash(4, 2000);

    expect(listed()).toEqual([1, 4, 3].map(idOf));
    expect(listed({ projectId: A })).toEqual([1, 4, 3].map(idOf));
    expect(read(1)).toMatchObject({ trashedAt: 3000 });
    expect(database.db.prepare('SELECT data FROM frames WHERE id = ?').get(idOf(1))?.data).toEqual(
      expect.not.stringContaining('trashedAt'),
    );
  });

  it('pages the trash with the cursor of an ordered list, across equal times and made-order', () => {
    for (let n = 1; n <= 7; n++) {
      frames.insert(frameOf(n));
    }
    // trashed out of the order they were made in; 2 and 6 share a time
    for (const [n, at] of new Map([
      [5, 100],
      [2, 200],
      [6, 200],
      [1, 300],
      [7, 400],
      [3, 500],
      [4, 600],
    ])) {
      trash(n, at);
    }
    const seen: FrameId[] = [];
    let cursor: string | undefined;
    do {
      const page = frames.list({ status: 'trashed', limit: 3, ...(cursor ? { cursor } : {}) });
      seen.push(...page.items.map((frame) => frame.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);

    expect(seen).toEqual([4, 3, 7, 1, 6, 2, 5].map(idOf));
  });

  it('refuses a bare row id as the cursor of the trash, and an ordered cursor elsewhere', () => {
    frames.insert(frameOf(1));
    expect(() => frames.list({ status: 'trashed', cursor: '5' })).toThrow(/cursor/);
    expect(() => frames.list({ cursor: 'p:5:1' })).toThrow(/cursor/);
  });

  it('clears the time when the row leaves the trash by a restore or a purge, and keeps it when the row only moves', () => {
    for (const n of [1, 2, 3]) {
      frames.insert(frameOf(n));
      trash(n, 7000 + n);
    }
    frames.update({ ...read(1), status: 'active', trashedAt: 7001 });
    frames.update({ ...read(2), status: 'purged' });
    frames.relocate({ ...read(3), projectId: B, threadId: 'thr_bbbbbbbbbb' });

    const stored = database.db.prepare('SELECT id, trashed_at FROM frames ORDER BY rowid').all();
    expect(stored).toEqual([
      { id: idOf(1), trashed_at: null },
      { id: idOf(2), trashed_at: null },
      { id: idOf(3), trashed_at: 7003 },
    ]);
    expect(read(1)).not.toHaveProperty('trashedAt');
    expect(read(3)).toMatchObject({ trashedAt: 7003, projectId: B });
  });

  it('keeps the time a trashed row holds when a later write (a vote) does not carry one, and takes a new one on a second trash', () => {
    frames.insert(frameOf(1));
    trash(1, 4000);
    const bare = { ...read(1) };
    delete bare.trashedAt;
    frames.update({ ...bare, vote: 'like' });
    expect(read(1)).toMatchObject({ trashedAt: 4000, vote: 'like' });

    frames.update({ ...read(1), status: 'active' });
    trash(1, 8000);
    expect(read(1)).toMatchObject({ trashedAt: 8000 });
  });
});
