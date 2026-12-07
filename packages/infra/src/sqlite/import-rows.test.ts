import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteFrames } from './frame-repository.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteTurnFeed } from './turn-feed.ts';
import { makeSqliteTurns } from './turn-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Frame, Turn } from '@onart/contracts';
import type { Clock, TurnFeedItem } from '@onart/core';

// Rows of uploaded pictures: an imported frame, an import turn, the feed with both.

const AT = '2026-10-18T12:00:00.000Z';
const clock: Clock = { now: () => new Date(AT) };
const HASH = (digit: string): string => digit.repeat(64);
const PROJECT = 'prj_aaaaaaaaaa';
const THREAD = 'thr_aaaaaaaaaa';
const turnId = (n: number): `trn_${string}` => `trn_${String(n).padStart(10, '0')}`;

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-import-rows-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  makeSqliteProjects(database.db).insert({
    id: PROJECT,
    slug: 'fern',
    name: 'fern',
    workspaceId: MAIN_WORKSPACE_ID,
    outputRoot: pathPairFromWindows('E:\\out'),
    createdAt: AT,
  });
  makeSqliteThreads(database.db).insert({
    id: THREAD,
    projectId: PROJECT,
    slug: 'main',
    createdAt: AT,
  });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** An uploaded picture's frame; `n` makes its id, key and file name. */
const uploaded = (n: number, over: Partial<Frame> = {}): Frame =>
  ({
    origin: 'imported',
    id: `frm_${String(n).padStart(10, '0')}`,
    key: HASH(String(n % 10)),
    imageSha256: HASH(String(n % 10)),
    projectId: PROJECT,
    threadId: THREAD,
    turnId: turnId(1),
    author: 'user',
    mode: 'import',
    width: 800,
    height: 600,
    transparent: true,
    parentId: null,
    warnings: [],
    createdAt: AT,
    files: {
      image: pathPairFromWindows(`E:\\out\\photo${String(n)}.webp`),
      sidecar: pathPairFromWindows(`E:\\out\\photo${String(n)}.json`),
    },
    upload: { name: `photo${String(n)}.webp`, format: 'webp', bytes: 321 },
    status: 'active',
    comment: null,
    ...over,
  }) as Frame;

const importTurn = (n: number, author: Turn['author'] = 'user'): Turn => ({
  kind: 'import',
  id: turnId(n),
  projectId: PROJECT,
  threadId: THREAD,
  author,
  createdAt: AT,
});

describe('an imported frame in the index', () => {
  it('round-trips with job_id empty, and a row written before the origin was recorded reads as generated', () => {
    const frames = makeSqliteFrames(database.db);
    const upload = uploaded(7);
    frames.insert(upload);

    expect(frames.findById(upload.id)).toEqual(upload);
    expect(frames.findActiveByKey(PROJECT, upload.key)).toEqual(upload);
    expect(frames.baseNameTaken(PROJECT, 'photo7')).toBe(true);
    const row = database.db
      .prepare('SELECT job_id, data FROM frames WHERE id = ?')
      .get(upload.id) as { job_id: string; data: string };
    expect(row.job_id).toBe('');
    expect(JSON.parse(row.data)).toMatchObject({ origin: 'imported' });
  });

  it('reads a row whose JSON has no origin as a generated frame', () => {
    const frames = makeSqliteFrames(database.db);
    const generated = {
      id: 'frm_0000000001',
      key: HASH('1'),
      imageSha256: HASH('c'),
      projectId: PROJECT,
      threadId: THREAD,
      turnId: 'trn_aaaaaaaaaa',
      jobId: 'job_aaaaaaaaaa',
      author: 'user',
      model: 'stub',
      adapterVersion: '1.0.0+stub',
      engineVersion: 'stub 1',
      mode: 'pattern',
      profile: 'standard',
      prompt: 'шуба',
      promptResolved: 'шуба',
      negative: '',
      seed: 1,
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
        image: pathPairFromWindows('E:\\out\\old_stub_s1.png'),
        sidecar: pathPairFromWindows('E:\\out\\old_stub_s1.json'),
      },
    };
    database.db
      .prepare(
        `INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, vote, comment, base_name, data, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', NULL, NULL, 'old_stub_s1', ?, ?)`,
      )
      .run(
        generated.id,
        generated.key,
        PROJECT,
        THREAD,
        'trn_aaaaaaaaaa',
        'job_aaaaaaaaaa',
        JSON.stringify(generated),
        AT,
      );
    frames.insert(uploaded(2));

    expect(frames.findById('frm_0000000001')).toMatchObject({ origin: 'generated', seed: 1 });
    expect(frames.list({}).items.map((item) => item.origin)).toEqual(['imported', 'generated']);
  });
});

describe('an import turn in the index', () => {
  it('is stored like a note: no request, no jobs, and read back', () => {
    const turns = makeSqliteTurns(database.db);
    const upload = importTurn(4, 'agent:fern');

    turns.insert(upload);

    expect(turns.findById(upload.id)).toEqual(upload);
    expect(turns.listByThread(THREAD)).toEqual([upload]);
    expect(turns.newestGenerateBy(THREAD, 'agent:fern')).toBeUndefined();
    expect(
      database.db.prepare('SELECT request, job_ids FROM turns WHERE id = ?').get(upload.id),
    ).toMatchObject({ request: null, job_ids: '[]' });
  });
});

/** The import item the feed gave, or a failure. */
const importItem = (item: TurnFeedItem | undefined): Extract<TurnFeedItem, { kind: 'import' }> => {
  if (item?.kind !== 'import') {
    throw new Error('expected an import item');
  }
  return item;
};

describe('the turn feed with uploads', () => {
  const generate = (n: number): Turn => ({
    kind: 'generate',
    id: turnId(n),
    projectId: PROJECT,
    threadId: THREAD,
    author: 'user',
    createdAt: AT,
    request: { projectId: PROJECT, threadId: THREAD, model: 'stub', mode: 'pattern', prompt: 'p' },
    jobIds: [],
  });

  it('puts an import turn in its place among the turns, with its frames (trashed ones too)', () => {
    const turns = makeSqliteTurns(database.db);
    turns.insert(generate(1));
    turns.insert(importTurn(2));
    turns.insert(generate(3));
    const frames = makeSqliteFrames(database.db);
    frames.insert(uploaded(21, { turnId: turnId(2) }));
    frames.insert(uploaded(22, { turnId: turnId(2), status: 'trashed' }));

    const page = makeSqliteTurnFeed(database.db).page({ projectId: PROJECT });

    expect(page.items.map((item) => item.kind)).toEqual(['generate', 'import', 'generate']);
    const upload = importItem(page.items[1]);
    expect(upload.turn).toMatchObject({ id: turnId(2) });
    expect(upload.frames.map((f) => [f.id, f.status])).toEqual([
      ['frm_0000000021', 'active'],
      ['frm_0000000022', 'trashed'],
    ]);
  });

  it('keeps the author filter for uploads', () => {
    const turns = makeSqliteTurns(database.db);
    turns.insert(importTurn(1, 'user'));
    turns.insert(importTurn(2, 'agent:fern'));
    const feed = makeSqliteTurnFeed(database.db);

    const mine = feed.page({ projectId: PROJECT, author: 'user' });
    const agents = feed.page({ projectId: PROJECT, author: 'agent' });

    expect(mine.items.map((item) => importItem(item).turn.id)).toEqual([turnId(1)]);
    expect(agents.items.map((item) => importItem(item).turn.id)).toEqual([turnId(2)]);
  });

  it('costs a fixed number of queries and pages uploads and generations through one cursor', () => {
    const turns = makeSqliteTurns(database.db);
    turns.insert(generate(1));
    turns.insert(importTurn(2));
    turns.insert(generate(3));
    makeSqliteFrames(database.db).insert(uploaded(21, { turnId: turnId(2) }));
    const feed = makeSqliteTurnFeed(database.db);

    const first = feed.page({ projectId: PROJECT, limit: 2 });
    const second = feed.page({ projectId: PROJECT, limit: 2, cursor: first.nextCursor ?? '' });
    const sql: string[] = [];
    const real = database.db.prepare.bind(database.db);
    database.db.prepare = (text: string) => {
      sql.push(text);
      return real(text);
    };
    feed.page({ projectId: PROJECT });

    expect(first.items.map((item) => item.kind)).toEqual(['generate', 'import']);
    expect(second.items.map((item) => item.kind)).toEqual(['generate']);
    expect(second.nextCursor).toBeNull();
    expect(sql.length).toBeLessThanOrEqual(4);
  });
});
