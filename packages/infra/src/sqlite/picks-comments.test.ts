import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteFrames } from './frame-repository.ts';
import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { shippedFrom } from './shipped-migrations.ts';
import { makeSqlitePickJournal } from './pick-journal.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteTurns } from './turn-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { Frame, GeneratedFrame, PickAction, ThreadId, Turn } from '@onart/contracts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-17T09:00:00.000Z') };
const AT = '2026-10-17T09:00:00.000Z';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-picks-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A project row; the schema before migration 015 has no workspace column, so it is named only where it exists. */
const seedProject = (db: DatabaseSync, letter: string): void => {
  const hasWorkspace = db
    .prepare('PRAGMA table_info(projects)')
    .all()
    .some((column) => column.name === 'workspace_id');
  db.prepare(
    `INSERT INTO projects (id, slug, name, output_root, created_at${hasWorkspace ? ', workspace_id' : ''}) VALUES (?, ?, ?, ?, ?${hasWorkspace ? ", 'wsp_0000000000'" : ''})`,
  ).run(
    `prj_${letter.repeat(10)}`,
    `p${letter}`,
    letter,
    '{"win":"E:\\\\out","wsl":"/mnt/e/out"}',
    AT,
  );
};

describe('migration 008', () => {
  /** A database at migration 007 with a project, a thread, two frames and a journal that has a gap. */
  const oldDatabase = (file: string): void => {
    const old = join(dir, 'old-migrations');
    mkdirSync(old);
    for (const name of readdirSync(STUDIO_MIGRATIONS_DIR).filter((one) => one < '008')) {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, name), join(old, name));
    }
    const database = openStudioDatabase({ file, clock, migrationsDir: old });
    const { db } = database;
    seedProject(db, 'a');
    makeSqliteThreads(db).insert({
      id: 'thr_aaaaaaaaaa',
      projectId: 'prj_aaaaaaaaaa',
      slug: 'main',
      createdAt: AT,
    });
    // The old tables have no comment column: write their rows by SQL, with a gap in `seq`.
    for (const n of [1, 2]) {
      const frame = frameOf(n);
      const body = Object.fromEntries(
        Object.entries(frame).filter(([key]) => !['status', 'starred', 'comment'].includes(key)),
      );
      db.prepare(
        `INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, starred, base_name, data, created_at)
         VALUES (?, ?, 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'trn_aaaaaaaaaa', 'job_aaaaaaaaaa', ?, ?, ?, ?, ?)`,
      ).run(
        frame.id,
        frame.key,
        'active',
        n === 1 ? 1 : 0,
        `f${String(n)}`,
        JSON.stringify(body),
        AT,
      );
    }
    const insert = db.prepare(
      "INSERT INTO pick_journal (seq, frame_id, thread_id, action, author, at) VALUES (?, ?, 'thr_aaaaaaaaaa', ?, ?, ?)",
    );
    insert.run(1, 'frm_0000000001', 'star', 'lead', AT);
    insert.run(2, 'frm_0000000002', 'trash', 'agent:claude', AT);
    insert.run(7, 'frm_0000000001', 'unstar', 'lead', AT);
    database.close();
  };

  it('rebuilds the journal keeping its rows and seq, and continues after the largest', () => {
    const file = join(dir, 'studio.db');
    oldDatabase(file);

    const database = openStudioDatabase({ file, clock });
    expect(database.applied).toEqual(shippedFrom('008-comments-notes'));
    const journal = makeSqlitePickJournal(database.db);
    expect(journal.list().map((entry) => [entry.seq, entry.action, entry.author])).toEqual([
      [1, 'like', 'user'],
      [2, 'trash', 'agent:claude'],
      [7, 'clear', 'user'],
    ]);
    const next = journal.append({
      frameId: 'frm_0000000001',
      threadId: 'thr_aaaaaaaaaa',
      action: 'comment',
      author: 'user',
      at: AT,
      comment: 'warmer',
    });
    expect(next.seq).toBe(8);
    expect(journal.list({ sinceSeq: 7 })).toEqual([next]);
    database.close();
  });

  it('keeps the frames, gives them no comment, and the new CHECK refuses a comment on a like', () => {
    const file = join(dir, 'studio.db');
    oldDatabase(file);

    const database = openStudioDatabase({ file, clock });
    const frames = makeSqliteFrames(database.db);
    expect(frames.findById('frm_0000000001')).toMatchObject({ vote: 'like', comment: null });
    expect(frames.findById('frm_0000000002')).toMatchObject({ comment: null });
    expect(() =>
      database.db
        .prepare(
          "INSERT INTO pick_journal (frame_id, thread_id, action, author, at, comment) VALUES ('frm_0000000001', 'thr_aaaaaaaaaa', 'like', 'lead', ?, 'x')",
        )
        .run(AT),
    ).toThrow();
    expect(() =>
      database.db
        .prepare(
          "INSERT INTO pick_journal (frame_id, thread_id, action, author, at) VALUES ('frm_0000000001', 'thr_aaaaaaaaaa', 'rate', 'lead', ?)",
        )
        .run(AT),
    ).toThrow();
    database.close();
  });
});

const frameOf = (n: number, over: Partial<GeneratedFrame> = {}): Frame => {
  const base = `fur_stub_s${String(n)}`;
  return {
    origin: 'generated',
    id: `frm_000000000${String(n)}`,
    key: String(n).repeat(64),
    imageSha256: 'c'.repeat(64),
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    turnId: 'trn_aaaaaaaaaa',
    jobId: 'job_aaaaaaaaaa',
    author: 'user',
    model: 'stub',
    adapterVersion: '1',
    engineVersion: 'stub 1',
    mode: 'pattern',
    profile: 'standard',
    prompt: 'p',
    promptResolved: 'p',
    negative: '',
    seed: n,
    width: 512,
    height: 512,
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
      image: pathPairFromWindows(`E:\\out\\fur\\${base}.png`),
      sidecar: pathPairFromWindows(`E:\\out\\fur\\${base}.json`),
    },
    status: 'active',
    comment: null,
    ...over,
  };
};

describe('comments, pick journal and notes over SQLite', () => {
  let database: StudioDatabase;
  beforeEach(() => {
    database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    for (const letter of ['a', 'b']) {
      seedProject(database.db, letter);
      makeSqliteThreads(database.db).insert({
        id: `thr_${letter.repeat(10)}`,
        projectId: `prj_${letter.repeat(10)}`,
        slug: 'main',
        createdAt: AT,
      });
    }
    makeSqliteThreads(database.db).insert({
      id: 'thr_cccccccccc',
      projectId: 'prj_aaaaaaaaaa',
      slug: 'second',
      createdAt: AT,
    });
  });
  afterEach(() => {
    database.close();
  });

  const inThread = (n: number, threadId: ThreadId, over: Partial<GeneratedFrame> = {}): Frame =>
    frameOf(n, {
      threadId,
      files: {
        image: pathPairFromWindows(`E:\\out\\${threadId}\\f${String(n)}.png`),
        sidecar: pathPairFromWindows(`E:\\out\\${threadId}\\f${String(n)}.json`),
      },
      ...over,
    });

  describe('frames', () => {
    it('stores a comment through update and reads it back; deleting stores null', () => {
      const frames = makeSqliteFrames(database.db);
      frames.insert(frameOf(1));
      frames.update(frameOf(1, { comment: 'warmer light' }));
      expect(frames.findById('frm_0000000001')?.comment).toBe('warmer light');
      frames.update(frameOf(1, { comment: null }));
      expect(frames.findById('frm_0000000001')?.comment).toBeNull();
    });

    it('inserts a frame with a comment and keeps it out of the stored JSON', () => {
      makeSqliteFrames(database.db).insert(frameOf(1, { comment: 'x' }));
      const row = database.db.prepare('SELECT comment, data FROM frames').get() as {
        comment: string;
        data: string;
      };
      expect(row.comment).toBe('x');
      expect(row.data).not.toContain('"comment"');
    });

    it('lists the voted or commented frames of a project or a thread, oldest first', () => {
      const frames = makeSqliteFrames(database.db);
      frames.insert(inThread(1, 'thr_aaaaaaaaaa', { vote: 'like' }));
      frames.insert(inThread(2, 'thr_aaaaaaaaaa'));
      frames.insert(inThread(3, 'thr_cccccccccc', { comment: 'c' }));
      frames.insert(inThread(4, 'thr_cccccccccc', { vote: 'dislike', status: 'trashed' }));
      frames.insert(inThread(5, 'thr_bbbbbbbbbb', { projectId: 'prj_bbbbbbbbbb', vote: 'like' }));

      const ids = (list: Frame[]): string[] => list.map((frame) => frame.id);
      expect(ids(frames.listPicked({ projectId: 'prj_aaaaaaaaaa' }))).toEqual([
        'frm_0000000001',
        'frm_0000000003',
        'frm_0000000004',
      ]);
      expect(
        ids(frames.listPicked({ projectId: 'prj_aaaaaaaaaa', threadId: 'thr_cccccccccc' })),
      ).toEqual(['frm_0000000003', 'frm_0000000004']);
      expect(ids(frames.listPicked({ projectId: 'prj_bbbbbbbbbb' }))).toEqual(['frm_0000000005']);
    });

    it('filters frames.list by the side of the author', () => {
      const frames = makeSqliteFrames(database.db);
      frames.insert(inThread(1, 'thr_aaaaaaaaaa'));
      frames.insert(inThread(2, 'thr_aaaaaaaaaa', { author: 'agent:claude' }));
      frames.insert(inThread(3, 'thr_aaaaaaaaaa', { author: 'agent:fern' }));

      const ids = (author: 'user' | 'agent'): string[] =>
        frames
          .list({ author })
          .items.map((frame) => frame.id)
          .sort();
      expect(ids('user')).toEqual(['frm_0000000001']);
      expect(ids('agent')).toEqual(['frm_0000000002', 'frm_0000000003']);
    });
  });

  describe('pick journal', () => {
    const setup = () => {
      const frames = makeSqliteFrames(database.db);
      frames.insert(inThread(1, 'thr_aaaaaaaaaa'));
      frames.insert(inThread(2, 'thr_cccccccccc'));
      frames.insert(inThread(3, 'thr_bbbbbbbbbb', { projectId: 'prj_bbbbbbbbbb' }));
      const journal = makeSqlitePickJournal(database.db);
      const add = (frame: number, thread: string, action: PickAction, comment?: string | null) =>
        journal.append({
          frameId: `frm_000000000${String(frame)}`,
          threadId: `thr_${thread.repeat(10)}`,
          action,
          author: 'user',
          at: AT,
          ...(comment === undefined ? {} : { comment }),
        });
      return { journal, add };
    };

    it('keeps the text of a comment, and null for a deleted one', () => {
      const { journal, add } = setup();
      add(1, 'a', 'comment', 'warmer');
      add(1, 'a', 'comment', null);
      add(1, 'a', 'like');

      const entries = journal.list();
      expect(entries.map((entry) => entry.comment)).toEqual(['warmer', null, undefined]);
      expect(entries[2]).not.toHaveProperty('comment');
    });

    it('reads by project, by thread and by sinceSeq, and caps with limit', () => {
      const { journal, add } = setup();
      add(1, 'a', 'like');
      add(2, 'c', 'like');
      add(3, 'b', 'like');
      add(1, 'a', 'comment', 'x');

      const seqs = (filter: Parameters<typeof journal.list>[0]): number[] =>
        journal.list(filter).map((entry) => entry.seq);
      expect(seqs({ projectId: 'prj_aaaaaaaaaa' })).toEqual([1, 2, 4]);
      expect(seqs({ projectId: 'prj_bbbbbbbbbb' })).toEqual([3]);
      expect(seqs({ threadId: 'thr_cccccccccc' })).toEqual([2]);
      expect(seqs({ projectId: 'prj_aaaaaaaaaa', sinceSeq: 1 })).toEqual([2, 4]);
      expect(seqs({ projectId: 'prj_aaaaaaaaaa', limit: 2 })).toEqual([1, 2]);
      expect(seqs({ projectId: 'prj_aaaaaaaaaa', sinceSeq: 2, limit: 5 })).toEqual([4]);
    });

    it('answers the newest seq of a scope, 0 for an empty one', () => {
      const { journal, add } = setup();
      expect(journal.newestSeq()).toBe(0);
      add(1, 'a', 'like');
      add(3, 'b', 'like');
      add(2, 'c', 'like');

      expect(journal.newestSeq()).toBe(3);
      expect(journal.newestSeq({ projectId: 'prj_bbbbbbbbbb' })).toBe(2);
      expect(journal.newestSeq({ threadId: 'thr_aaaaaaaaaa' })).toBe(1);
      expect(journal.newestSeq({ projectId: 'prj_cccccccccc' })).toBe(0);
    });
  });

  describe('note turns', () => {
    const generate = (id: string, author: string): Turn =>
      ({
        kind: 'generate',
        id,
        projectId: 'prj_aaaaaaaaaa',
        threadId: 'thr_aaaaaaaaaa',
        author,
        createdAt: AT,
        request: {
          projectId: 'prj_aaaaaaaaaa',
          threadId: 'thr_aaaaaaaaaa',
          model: 'stub',
          mode: 'pattern',
          prompt: 'p',
        },
        jobIds: [],
      }) as Turn;

    it('round-trips a note with its frames and the turn it is about', () => {
      const turns = makeSqliteTurns(database.db);
      turns.insert(generate('trn_aaaaaaaaaa', 'agent:claude'));
      const note: Turn = {
        kind: 'note',
        id: 'trn_bbbbbbbbbb',
        projectId: 'prj_aaaaaaaaaa',
        threadId: 'thr_aaaaaaaaaa',
        author: 'agent:claude',
        message: 'три варіанти',
        createdAt: AT,
        frameIds: ['frm_0000000001', 'frm_0000000002'],
        aboutTurnId: 'trn_aaaaaaaaaa',
      };
      turns.insert(note);
      turns.insert({ ...note, id: 'trn_cccccccccc', frameIds: undefined, aboutTurnId: undefined });

      expect(turns.findById('trn_bbbbbbbbbb')).toEqual(note);
      const bare = turns.findById('trn_cccccccccc');
      expect(bare).not.toHaveProperty('frameIds');
      expect(bare).not.toHaveProperty('aboutTurnId');
    });

    it('finds the newest generation turn of an author in a thread, never a note', () => {
      const turns = makeSqliteTurns(database.db);
      turns.insert(generate('trn_aaaaaaaaaa', 'agent:claude'));
      turns.insert(generate('trn_bbbbbbbbbb', 'agent:claude'));
      turns.insert(generate('trn_cccccccccc', 'user'));
      turns.insert({
        kind: 'note',
        id: 'trn_dddddddddd',
        projectId: 'prj_aaaaaaaaaa',
        threadId: 'thr_aaaaaaaaaa',
        author: 'agent:claude',
        message: 'x',
        createdAt: AT,
      });

      expect(turns.newestGenerateBy('thr_aaaaaaaaaa', 'agent:claude')?.id).toBe('trn_bbbbbbbbbb');
      expect(turns.newestGenerateBy('thr_aaaaaaaaaa', 'user')?.id).toBe('trn_cccccccccc');
      expect(turns.newestGenerateBy('thr_aaaaaaaaaa', 'agent:fern')).toBeUndefined();
      expect(turns.newestGenerateBy('thr_cccccccccc', 'agent:claude')).toBeUndefined();
    });
  });
});
