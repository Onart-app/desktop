import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteFrames } from './frame-repository.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqlitePickJournal } from './pick-journal.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteTurnFeed } from './turn-feed.ts';
import { makeSqliteTurns } from './turn-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Frame, Turn } from '@onart/contracts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-18T12:00:00.000Z') };
const AT = '2026-10-18T12:00:00.000Z';
const A = 'prj_aaaaaaaaaa';
const B = 'prj_bbbbbbbbbb';
const thread = (letter: string): `thr_${string}` => `thr_${letter.repeat(10)}`;
const turn = (letter: string): `trn_${string}` => `trn_${letter.repeat(10)}`;

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-relocate-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  const projects = makeSqliteProjects(database.db);
  const threads = makeSqliteThreads(database.db);
  for (const [id, letter] of [
    [A, 'a'],
    [B, 'b'],
  ] as const) {
    projects.insert({
      id,
      slug: `p${letter}`,
      name: letter,
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows(`E:\\${letter}`),
      createdAt: AT,
    });
    threads.insert({ id: thread(letter), projectId: id, slug: 'main', createdAt: AT });
  }
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A turn of a project's main thread, as the generation (with its request) or the import makes it. */
const turnOf = (letter: string, kind: 'generate' | 'import'): Turn => {
  const projectId = letter === 'a' ? A : B;
  const base = {
    id: turn(letter),
    projectId,
    threadId: thread(letter),
    author: 'user',
    createdAt: AT,
  };
  return kind === 'import'
    ? ({ ...base, kind } as Turn)
    : ({
        ...base,
        kind,
        request: {
          projectId,
          threadId: thread(letter),
          model: 'stub',
          mode: 'pattern',
          prompt: 'p',
        },
        jobIds: [],
      } as Turn);
};

const frameIn = (
  letter: string,
  name: string,
  over: Partial<Extract<Frame, { origin: 'generated' }>> = {},
): Frame => ({
  origin: 'generated',
  id: 'frm_0000000001',
  key: '1'.repeat(64),
  imageSha256: 'c'.repeat(64),
  projectId: letter === 'a' ? A : B,
  threadId: thread(letter),
  turnId: turn(letter),
  jobId: 'job_0000000001',
  author: 'user',
  model: 'stub',
  adapterVersion: '1',
  engineVersion: 'stub 1',
  mode: 'pattern',
  profile: 'standard',
  prompt: 'p',
  promptResolved: 'p',
  negative: '',
  seed: 1,
  width: 512,
  height: 640,
  steps: 6,
  cfg: 3,
  transparent: false,
  refs: [],
  loras: [],
  parentId: null,
  warnings: [],
  timings: { queueMs: 1, runMs: 2 },
  createdAt: AT,
  files: {
    image: pathPairFromWindows(`E:\\${letter}\\${name}.png`),
    sidecar: pathPairFromWindows(`E:\\${letter}\\${name}.json`),
  },
  status: 'active',
  ...over,
});

describe('makeSqliteFrames.relocate', () => {
  it('re-indexes a frame under another project, thread, turn and file name, keeping vote and comment', () => {
    const frames = makeSqliteFrames(database.db);
    const turns = makeSqliteTurns(database.db);
    turns.insert(turnOf('a', 'generate'));
    turns.insert(turnOf('b', 'generate'));
    frames.insert(frameIn('a', 'pic', { vote: 'like', comment: 'keep' }));

    frames.relocate(frameIn('b', 'pic_v2', { vote: 'like', comment: 'keep' }));

    expect(frames.findById('frm_0000000001')).toMatchObject({
      projectId: B,
      threadId: thread('b'),
      turnId: turn('b'),
      vote: 'like',
      comment: 'keep',
      files: { image: { win: 'E:\\b\\pic_v2.png' } },
    });
    expect(frames.list({ projectId: A }).items).toEqual([]);
    expect(frames.list({ projectId: B }).items).toHaveLength(1);
    expect(frames.baseNameTaken(A, 'pic')).toBe(false);
    expect(frames.baseNameTaken(B, 'pic_v2')).toBe(true);
    expect(frames.listPicked({ projectId: B })).toHaveLength(1);
  });

  it('a moved frame keeps its row id and takes the first place of the new project', () => {
    const frames = makeSqliteFrames(database.db);
    makeSqliteTurns(database.db).insert(turnOf('b', 'generate'));
    makeSqliteTurns(database.db).insert(turnOf('a', 'generate'));
    frames.insert(frameIn('a', 'old', { id: 'frm_0000000001' }));
    frames.insert(frameIn('b', 'newer', { id: 'frm_0000000002', key: '2'.repeat(64) }));

    frames.relocate(frameIn('b', 'old', { id: 'frm_0000000001' }));

    expect(frames.list({ projectId: B }).items.map((frame) => frame.id)).toEqual([
      'frm_0000000001',
      'frm_0000000002',
    ]);
  });

  it('refuses a name the new place already holds with CONFLICT, and an unknown frame with NOT_FOUND', () => {
    const frames = makeSqliteFrames(database.db);
    makeSqliteTurns(database.db).insert(turnOf('a', 'generate'));
    frames.insert(frameIn('a', 'pic'));
    frames.insert(frameIn('b', 'pic', { id: 'frm_0000000002', key: '2'.repeat(64) }));

    expect(() => {
      frames.relocate(frameIn('b', 'pic'));
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }) as Error);
    expect(frames.findById('frm_0000000001')?.projectId).toBe(A);
    expect(() => {
      frames.relocate(frameIn('b', 'x', { id: 'frm_0000000009' }));
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);
  });

  it('records where a pair move comes from, and a relocate clears it with the row write', () => {
    const frames = makeSqliteFrames(database.db);
    makeSqliteTurns(database.db).insert(turnOf('a', 'generate'));
    frames.insert(frameIn('a', 'pic'));
    const from = { image: 'E:\\a\\pic.png', sidecar: 'E:\\a\\pic.json' };
    const to = { image: 'E:\\gallery\\_trash\\pic.png', sidecar: 'E:\\gallery\\_trash\\pic.json' };

    frames.markMove('frm_0000000001', { to, from });

    expect(frames.pendingMove('frm_0000000001')).toEqual({ to, from });
    expect(frames.listMoves()).toEqual([{ frame: frames.findById('frm_0000000001'), to, from }]);
    frames.relocate(frameIn('a', 'pic'));
    expect(frames.pendingMove('frm_0000000001')).toBeUndefined();
    expect(frames.listMoves()).toEqual([]);
  });

  describe('with a card', () => {
    const MAIN = 'frm_0000000001';
    const VERSION = 'frm_0000000002';

    /** A card of a main and a version of it, in project a; the version has been trashed. */
    const cardWithTrashedVersion = () => {
      const frames = makeSqliteFrames(database.db);
      makeSqliteTurns(database.db).insert(turnOf('a', 'generate'));
      frames.insert(frameIn('a', 'main', { id: MAIN }));
      frames.insert(frameIn('a', 'take2', { id: VERSION, key: '2'.repeat(64), cardId: MAIN }), {
        asMain: false,
      });
      frames.update({ ...frameIn('a', 'take2', { id: VERSION, cardId: MAIN }), status: 'trashed' });
      return frames;
    };

    it('takes the card with the row in one write: the version comes back as the main of a card of its own', () => {
      const frames = cardWithTrashedVersion();

      frames.relocate(frameIn('a', 'take2', { id: VERSION }), { id: 'crd_0000000009', main: true });

      expect(frames.findById(VERSION)).toMatchObject({
        status: 'active',
        cardId: 'crd_0000000009',
      });
      expect(frames.findById(VERSION)).not.toHaveProperty('main');
      expect(frames.list({ projectId: A, versions: 'main' }).items.map((one) => one.id)).toEqual([
        VERSION,
        MAIN,
      ]);
    });

    it('changes neither the card nor the row when the row cannot be written', () => {
      const frames = cardWithTrashedVersion();
      frames.insert(frameIn('b', 'taken', { id: 'frm_0000000003', key: '3'.repeat(64) }));
      const before = frames.findById(VERSION);

      expect(() => {
        frames.relocate(frameIn('b', 'taken', { id: VERSION }), {
          id: 'crd_0000000009',
          main: true,
        });
      }).toThrow(expect.objectContaining({ code: 'CONFLICT' }) as Error);

      expect(frames.findById(VERSION)).toEqual(before);
      expect(frames.findById(VERSION)).toMatchObject({ cardId: MAIN, main: false });
    });

    it('puts a row back into its card as a version, holding no place and no mark', () => {
      const frames = cardWithTrashedVersion();
      frames.relocate(frameIn('a', 'take2', { id: VERSION }), { id: 'crd_0000000009', main: true });

      frames.relocate(
        { ...frameIn('a', 'take2', { id: VERSION }), status: 'trashed' },
        { id: MAIN, main: false },
      );

      expect(frames.findById(VERSION)).toMatchObject({
        status: 'trashed',
        cardId: MAIN,
        main: false,
      });
      expect(frames.versionsOf(MAIN).map((one) => one.id)).toEqual([MAIN, VERSION]);
    });
  });
});

describe('a project removed after its frame moved out', () => {
  it('keeps the frame’s picks: they follow it to its new thread, as a burial leaves them', () => {
    const frames = makeSqliteFrames(database.db);
    const journal = makeSqlitePickJournal(database.db);
    makeSqliteTurns(database.db).insert(turnOf('a', 'generate'));
    makeSqliteTurns(database.db).insert(turnOf('b', 'generate'));
    frames.insert(frameIn('a', 'pic'));
    journal.append({
      frameId: 'frm_0000000001',
      threadId: thread('a'),
      action: 'like',
      author: 'user',
      at: AT,
    });
    frames.relocate(frameIn('b', 'pic'));

    const projects = makeSqliteProjects(database.db);
    projects.close(A);
    projects.remove(A);

    expect(database.db.prepare('SELECT frame_id, thread_id FROM pick_journal').all()).toEqual([
      { frame_id: 'frm_0000000001', thread_id: thread('b') },
    ]);
  });
});

describe('the turn feed after a move', () => {
  it('shows the moved frame under the twin turn of the target and no longer in the source', () => {
    const frames = makeSqliteFrames(database.db);
    const turns = makeSqliteTurns(database.db);
    turns.insert(turnOf('a', 'generate'));
    frames.insert(frameIn('a', 'pic'));
    turns.insert(turnOf('b', 'generate'));
    frames.relocate(frameIn('b', 'pic'));

    const feed = makeSqliteTurnFeed(database.db);
    const target = feed.page({ projectId: B }).items[0];
    const source = feed.page({ projectId: A }).items[0];
    expect(target?.kind === 'generate' && target.frames.map((frame) => frame.id)).toEqual([
      'frm_0000000001',
    ]);
    expect(source?.kind === 'generate' && source.frames).toEqual([]);
  });

  it('keeps an import turn’s group for a moved imported picture', () => {
    const frames = makeSqliteFrames(database.db);
    const turns = makeSqliteTurns(database.db);
    turns.insert(turnOf('a', 'import'));
    turns.insert(turnOf('b', 'import'));
    frames.insert(frameIn('a', 'photo'));
    frames.relocate(frameIn('b', 'photo'));

    const item = makeSqliteTurnFeed(database.db).page({ projectId: B }).items[0];
    expect(item?.kind === 'import' && item.frames.map((frame) => frame.id)).toEqual([
      'frm_0000000001',
    ]);
  });
});

describe('a project’s own order of frames', () => {
  const idN = (n: number) => `frm_000000000${String(n)}` as const;
  /** Frames 1..n in project A, inserted in order, and the repository. */
  const inA = (count: number) => {
    const frames = makeSqliteFrames(database.db);
    makeSqliteTurns(database.db).insert(turnOf('a', 'generate'));
    for (let n = 1; n <= count; n += 1) {
      frames.insert(frameIn('a', `pic${String(n)}`, { id: idN(n), key: String(n).repeat(64) }));
    }
    return frames;
  };
  const listedIds = (frames: ReturnType<typeof makeSqliteFrames>) =>
    frames.list({ projectId: A, status: 'active' }).items.map((item) => item.id);

  it('puts every new frame first, and a burst of saves never shares a position', () => {
    const frames = inA(5);
    expect(listedIds(frames)).toEqual([idN(5), idN(4), idN(3), idN(2), idN(1)]);
    const positions = database.db.prepare('SELECT position FROM frames').all();
    expect(new Set(positions.map((row) => row.position)).size).toBe(5);
  });

  it('writes positions: first, last and a place between, and pages the own order with its cursor', () => {
    const frames = inA(5);
    frames.setPositions([{ id: idN(1), position: 100 }]);
    frames.setPositions([{ id: idN(5), position: -3 }]);
    expect(frames.listOrder(A).map((row) => row.id)).toEqual([
      idN(1),
      idN(4),
      idN(3),
      idN(2),
      idN(5),
    ]);

    const first = frames.list({ projectId: A, limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual([idN(1), idN(4)]);
    const second = frames.list({ projectId: A, limit: 2, cursor: first.nextCursor ?? '' });
    expect(second.items.map((item) => item.id)).toEqual([idN(3), idN(2)]);
    const third = frames.list({ projectId: A, limit: 2, cursor: second.nextCursor ?? '' });
    expect(third.items.map((item) => item.id)).toEqual([idN(5)]);
    expect(third.nextCursor).toBeNull();
    expect(frames.inPositionOrder([idN(4), idN(1), idN(5), idN(2)])).toEqual([
      idN(5),
      idN(2),
      idN(4),
      idN(1),
    ]);
  });

  it('keeps the two cursor kinds apart: a bare row id is refused for a project list, a position cursor elsewhere', () => {
    const frames = inA(3);
    const own = frames.list({ projectId: A, limit: 1 }).nextCursor ?? '';
    const byRow = frames.list({ limit: 1 }).nextCursor ?? '';
    expect(own).toMatch(/^p:/);
    expect(byRow).toMatch(/^\d+$/);
    expect(() => frames.list({ projectId: A, cursor: byRow })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }) as Error,
    );
    expect(() => frames.list({ cursor: own })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }) as Error,
    );
    expect(() => frames.list({ projectId: A, cursor: 'p:1; DROP' })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }) as Error,
    );
  });

  it('lists the trash and «Обране» by time, whatever the own order says', () => {
    const frames = inA(3);
    frames.setPositions([{ id: idN(1), position: 100 }]);
    for (const n of [1, 2, 3]) {
      const found = frames.findById(idN(n));
      if (found === undefined) {
        throw new Error('missing');
      }
      frames.update({ ...found, status: 'trashed', favorite: true });
    }
    expect(frames.list({ projectId: A, status: 'trashed' }).items.map((i) => i.id)).toEqual([
      idN(3),
      idN(2),
      idN(1),
    ]);
    expect(frames.list({ projectId: A, favorite: true }).items.map((i) => i.id)).toEqual([
      idN(3),
      idN(2),
      idN(1),
    ]);
  });

  it('gives a frame back from the trash the place it had, whichever way it is written back', () => {
    const frames = inA(5);
    const [two, three, four] = [2, 3, 4].map((n) => frames.findById(idN(n)));
    if (two === undefined || three === undefined || four === undefined) {
      throw new Error('missing');
    }
    frames.update({ ...three, vote: 'like' });
    expect(listedIds(frames)).toEqual([idN(5), idN(4), idN(3), idN(2), idN(1)]);

    for (const row of [two, three, four]) {
      frames.update({ ...row, status: 'trashed' });
    }
    expect(listedIds(frames)).toEqual([idN(5), idN(1)]);
    // a frame saved meanwhile stands first; the restored ones do not jump over it
    frames.insert(frameIn('a', 'pic6', { id: idN(6), key: '6'.repeat(64) }));
    frames.update({ ...two, status: 'active' });
    // relocate: the project stays, so the place stays
    frames.relocate({ ...three, status: 'active' });
    frames.update({ ...four, status: 'active' });
    expect(listedIds(frames)).toEqual([idN(6), idN(5), idN(4), idN(3), idN(2), idN(1)]);
  });

  it('shows the grouped view’s frames of a turn in the own order, lowest place first', () => {
    const frames = inA(3);
    frames.setPositions([{ id: idN(1), position: 100 }]);
    const item = makeSqliteTurnFeed(database.db).page({ projectId: A }).items[0];
    expect(item?.kind === 'generate' && item.frames.map((frame) => frame.id)).toEqual([
      idN(2),
      idN(3),
      idN(1),
    ]);
  });
});
