import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteAssets } from './asset-repository.ts';
import { makeSqliteFrames } from './frame-repository.ts';
import { makeSqliteJobs } from './job-repository.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqlitePickJournal } from './pick-journal.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteTurns } from './turn-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type {
  Asset,
  Author,
  Frame,
  FrameId,
  GeneratedFrame,
  Job,
  PickAction,
  ResolvedJob,
  ThreadId,
  Turn,
} from '@onart/contracts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-16T12:00:00.000Z') };
const AT = '2026-10-16T12:00:00.000Z';

let dir: string;
let database: StudioDatabase;
const addThread = (id: ThreadId, slug: string): void => {
  makeSqliteThreads(database.db).insert({ id, projectId: 'prj_aaaaaaaaaa', slug, createdAt: AT });
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-gen-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  makeSqliteProjects(database.db).insert({
    id: 'prj_aaaaaaaaaa',
    slug: 'fern',
    name: 'fern',
    workspaceId: MAIN_WORKSPACE_ID,
    outputRoot: pathPairFromWindows('E:\\out'),
    createdAt: AT,
  });
  addThread('thr_aaaaaaaaaa', 'red-scarf');
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const HASH = (digit: string): string => digit.repeat(64);

const frame = (n: number, over: Partial<GeneratedFrame> = {}): Frame => {
  const base = `red-scarf_stub_s${String(n)}`;
  return {
    origin: 'generated',
    id: `frm_000000000${String(n)}`,
    key: HASH(String(n)),
    imageSha256: HASH('c'),
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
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
    seed: n,
    width: 512,
    height: 512,
    steps: 6,
    cfg: 3,
    transparent: false,
    refs: [],
    loras: [],
    parentId: null,
    warnings: ['one'],
    timings: { queueMs: 1, runMs: 2 },
    createdAt: AT,
    files: {
      image: pathPairFromWindows(`E:\\out\\red-scarf\\${base}.png`),
      sidecar: pathPairFromWindows(`E:\\out\\red-scarf\\${base}.json`),
    },
    status: 'active',
    comment: null,
    ...over,
  };
};

const turn: Turn = {
  kind: 'generate',
  id: 'trn_aaaaaaaaaa',
  projectId: 'prj_aaaaaaaaaa',
  threadId: 'thr_aaaaaaaaaa',
  author: 'agent:fern',
  createdAt: AT,
  request: {
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    model: 'stub',
    mode: 'pattern',
    prompt: 'шуба',
    seeds: [1, 2],
  },
  jobIds: ['job_aaaaaaaaaa', 'job_bbbbbbbbbb'],
};

describe('makeSqliteTurns', () => {
  it('keeps a generate turn with its request and job ids, and a note, oldest first', () => {
    const turns = makeSqliteTurns(database.db);
    const note: Turn = {
      kind: 'note',
      id: 'trn_bbbbbbbbbb',
      projectId: 'prj_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
      author: 'user',
      message: 'liked the second',
      createdAt: '2026-10-16T12:00:01.000Z',
    };
    turns.insert(note);
    turns.insert(turn);

    expect(turns.listByThread('thr_aaaaaaaaaa')).toEqual([turn, note]);
    expect(turns.findById('trn_aaaaaaaaaa')).toEqual(turn);
    expect(turns.findById('trn_cccccccccc')).toBeUndefined();
    expect(() => {
      turns.insert(turn);
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }) as Error);
  });
});

describe('makeSqliteFrames', () => {
  it('round-trips a frame and finds an active one by key within its project', () => {
    const frames = makeSqliteFrames(database.db);
    const first = frame(1);
    frames.insert(first);
    frames.insert(frame(2, { status: 'trashed' }));

    expect(frames.findById('frm_0000000001')).toEqual(first);
    expect(frames.findActiveByKey('prj_aaaaaaaaaa', HASH('1'))).toEqual(first);
    expect(frames.findActiveByKey('prj_aaaaaaaaaa', HASH('2'))).toBeUndefined();
    expect(frames.findActiveByKey('prj_bbbbbbbbbb', HASH('1'))).toBeUndefined();
    expect(frames.findById('frm_0000000009')).toBeUndefined();
    // a model a frame was made with, trashed or not
    expect(frames.modelsDrawn(['stub', 'other', ''])).toEqual(new Set(['stub']));
    expect(frames.modelsDrawn([])).toEqual(new Set());
  });

  it('holds file names per project, also for trashed frames, and refuses a twin in a thread', () => {
    const frames = makeSqliteFrames(database.db);
    frames.insert(frame(1, { status: 'trashed' }));

    expect(frames.baseNameTaken('prj_aaaaaaaaaa', 'red-scarf_stub_s1')).toBe(true);
    expect(frames.baseNameTaken('prj_aaaaaaaaaa', 'red-scarf_stub_s2')).toBe(false);
    expect(frames.baseNameTaken('prj_bbbbbbbbbb', 'red-scarf_stub_s1')).toBe(false);
    expect(() => {
      frames.insert(frame(1, { id: 'frm_0000000005' }));
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }) as Error);
  });

  it('sees a name used in any folder of the project: a thread folder and the root alike', () => {
    addThread('thr_bbbbbbbbbb', 'other');
    const frames = makeSqliteFrames(database.db);
    frames.insert(frame(1)); // an old frame in E:\out\red-scarf\
    frames.insert(
      frame(2, {
        threadId: 'thr_bbbbbbbbbb',
        files: {
          image: pathPairFromWindows('E:\\out\\second_stub_s2.png'),
          sidecar: pathPairFromWindows('E:\\out\\second_stub_s2.json'),
        },
      }),
    ); // a new frame straight in the root

    expect(frames.baseNameTaken('prj_aaaaaaaaaa', 'red-scarf_stub_s1')).toBe(true);
    expect(frames.baseNameTaken('prj_aaaaaaaaaa', 'second_stub_s2')).toBe(true);
  });

  it('lists newest first with filters and a cursor, and rejects a foreign cursor', () => {
    const frames = makeSqliteFrames(database.db);
    [1, 2, 3].forEach((n) => {
      frames.insert(frame(n, n === 2 ? { status: 'trashed' } : {}));
    });

    const page = frames.list({ projectId: 'prj_aaaaaaaaaa', limit: 2 });
    expect(page.items.map((item) => item.id)).toEqual(['frm_0000000003', 'frm_0000000002']);
    const rest = frames.list({
      projectId: 'prj_aaaaaaaaaa',
      limit: 2,
      cursor: page.nextCursor ?? '',
    });
    expect(rest.items.map((item) => item.id)).toEqual(['frm_0000000001']);
    expect(rest.nextCursor).toBeNull();
    expect(frames.list({ status: 'trashed' }).items.map((item) => item.id)).toEqual([
      'frm_0000000002',
    ]);
    expect(frames.list({ turnId: 'trn_zzzzzzzzzz' }).items).toEqual([]);
    expect(() => frames.list({ cursor: '1; DROP TABLE frames' })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }) as Error,
    );
  });
});

describe('makeSqliteFrames votes and update', () => {
  it('keeps a vote, filters by it across projects and updates status, vote and paths', () => {
    const frames = makeSqliteFrames(database.db);
    frames.insert(frame(1, { vote: 'like' }));
    frames.insert(frame(2));
    frames.insert(frame(3, { vote: 'dislike' }));
    expect(frames.findById('frm_0000000001')?.vote).toBe('like');
    expect(frames.findById('frm_0000000002')).not.toHaveProperty('vote');
    const ids = (filter: Parameters<typeof frames.list>[0]) =>
      frames.list(filter).items.map((item) => item.id);
    expect(ids({ vote: 'like' })).toEqual(['frm_0000000001']);
    expect(ids({ vote: 'dislike' })).toEqual(['frm_0000000003']);
    expect(ids({ vote: 'not-dislike' })).toEqual(['frm_0000000002', 'frm_0000000001']);
    expect(ids({ vote: 'unvoted' })).toEqual(['frm_0000000002']);
    expect(ids({ vote: 'not-like' })).toEqual(['frm_0000000003', 'frm_0000000002']);
    expect(ids({ vote: 'voted' })).toEqual(['frm_0000000003', 'frm_0000000001']);
    expect(ids({})).toHaveLength(3);

    const moved = frame(2, {
      status: 'trashed',
      vote: 'like',
      files: {
        image: pathPairFromWindows('E:\\out\\_trash\\red-scarf\\red-scarf_stub_s2.png'),
        sidecar: pathPairFromWindows('E:\\out\\_trash\\red-scarf\\red-scarf_stub_s2.json'),
      },
    });
    frames.update(moved);
    expect(frames.findById('frm_0000000002')).toEqual(moved);
    expect(frames.baseNameTaken('prj_aaaaaaaaaa', 'red-scarf_stub_s2')).toBe(true);
    expect(frames.list({ vote: 'like', status: 'trashed' }).items).toEqual([moved]);
    expect(() => {
      frames.update(frame(7));
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);
  });
});

describe('makeSqlitePickJournal', () => {
  it('appends with a growing seq and lists by thread and sinceSeq, oldest first', () => {
    makeSqliteFrames(database.db).insert(frame(1));
    addThread('thr_bbbbbbbbbb', 'other');
    makeSqliteFrames(database.db).insert(
      frame(2, {
        threadId: 'thr_bbbbbbbbbb',
        files: {
          image: pathPairFromWindows('E:\\out\\other\\a.png'),
          sidecar: pathPairFromWindows('E:\\out\\other\\a.json'),
        },
      }),
    );
    const journal = makeSqlitePickJournal(database.db);
    const draft = (frameId: FrameId, threadId: ThreadId, action: PickAction, author: Author) => ({
      frameId,
      threadId,
      action,
      author,
      at: AT,
    });
    const first = journal.append(draft('frm_0000000001', 'thr_aaaaaaaaaa', 'like', 'user'));
    const second = journal.append(draft('frm_0000000002', 'thr_bbbbbbbbbb', 'trash', 'agent:fern'));
    const third = journal.append(draft('frm_0000000001', 'thr_aaaaaaaaaa', 'clear', 'user'));

    expect([first.seq, second.seq, third.seq]).toEqual([1, 2, 3]);
    expect(journal.list()).toEqual([first, second, third]);
    expect(journal.list({ threadId: 'thr_aaaaaaaaaa' })).toEqual([first, third]);
    expect(journal.list({ sinceSeq: 1 })).toEqual([second, third]);
    expect(journal.list({ threadId: 'thr_bbbbbbbbbb', sinceSeq: 2 })).toEqual([]);
  });
});

describe('makeSqliteAssets', () => {
  const asset: Asset = {
    id: 'ast_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    sha256: HASH('d'),
    name: 'coat.png',
    format: 'png',
    width: 100,
    height: 50,
    path: pathPairFromWindows(`E:\\out\\_refs\\${HASH('d')}.png`),
    createdAt: AT,
  };

  it('finds an asset by id and by hash within its project, one hash once per project', () => {
    const assets = makeSqliteAssets(database.db);
    assets.insert(asset);

    expect(assets.findById('ast_aaaaaaaaaa')).toEqual(asset);
    expect(assets.findByHash('prj_aaaaaaaaaa', HASH('d'))).toEqual(asset);
    expect(assets.findByHash('prj_bbbbbbbbbb', HASH('d'))).toBeUndefined();
    expect(() => {
      assets.insert({ ...asset, id: 'ast_bbbbbbbbbb' });
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }) as Error);
  });
});

describe('makeSqliteJobs', () => {
  const resolved: ResolvedJob = {
    jobId: 'job_aaaaaaaaaa',
    model: 'stub',
    adapterVersion: '1.0.0+stub',
    mode: 'pattern',
    profile: 'standard',
    prompt: 'p',
    promptResolved: 'p',
    negative: '',
    seed: 1,
    width: 64,
    height: 64,
    steps: 1,
    cfg: 1,
    transparent: false,
    refs: [],
    loras: [],
  };
  const job = (n: number, over: Partial<Job> = {}): Job => ({
    id: `job_${String(n).repeat(10)}`,
    turnId: 'trn_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    author: 'user',
    model: 'stub',
    mode: 'pattern',
    seed: n,
    state: 'queued',
    priority: 10,
    attempts: 0,
    prompt: 'p', // read back from the resolved prompt
    settled: { profile: 'standard', width: 64, height: 64, steps: 1, cfg: 1, loras: [] }, // and the settled parameters
    createdAt: AT,
    ...over,
  });
  const setup = () => {
    makeSqliteTurns(database.db).insert(turn);
    makeSqliteFrames(database.db).insert(frame(1));
    return makeSqliteJobs(database.db);
  };

  it('keeps the procedure and source of a post-processing job, and none on a generation job', () => {
    const jobs = setup();
    const postprocess = {
      kind: 'upscale-2048' as const,
      source: {
        ref: frame(1).id,
        sha256: HASH('a'),
        path: 'E:\\out\\a.png',
        width: 64,
        height: 64,
      },
      baseName: 'a_2048',
    };
    jobs.insert({ job: job(1), resolved, key: HASH('1'), warnings: [], postprocess });
    jobs.insert({ job: job(2), resolved, key: HASH('2'), warnings: [] });

    expect(jobs.findRecord('job_1111111111')?.postprocess).toEqual(postprocess);
    expect(jobs.findRecord('job_2222222222')).not.toHaveProperty('postprocess');
  });

  it('stores a job with its resolved parameters and returns it as a record', () => {
    const jobs = setup();
    jobs.insert({ job: job(1), resolved, key: HASH('1'), warnings: ['w'] });

    expect(jobs.findById('job_1111111111')).toEqual(job(1));
    expect(jobs.findRecord('job_1111111111')).toEqual({
      job: job(1),
      resolved,
      key: HASH('1'),
      warnings: ['w'],
    });
    expect(jobs.findById('job_2222222222')).toBeUndefined();
    expect(() => {
      jobs.insert({ job: job(1), resolved, key: HASH('1'), warnings: [] });
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }) as Error);
  });

  it('updates the mutable fields, including progress, an error and the frame', () => {
    const jobs = setup();
    jobs.insert({ job: job(1), resolved, key: HASH('1'), warnings: [] });

    const running = job(1, {
      state: 'running',
      attempts: 1,
      startedAt: AT,
      progress: { phase: 'running', step: 2, steps: 6 },
    });
    jobs.update(running);
    expect(jobs.findById(running.id)).toEqual(running);

    const failed = job(1, {
      state: 'failed',
      attempts: 1,
      error: { code: 'ENGINE_FAILED', message: 'oom', details: { kind: 'oom' } },
      finishedAt: AT,
    });
    jobs.update(failed);
    expect(jobs.findById(failed.id)).toEqual(failed);

    const done = job(1, { state: 'done', frameId: 'frm_0000000001', finishedAt: AT });
    jobs.update(done);
    expect(jobs.findById(done.id)).toEqual(done);
    expect(() => {
      jobs.update(job(9));
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);
  });

  it('lists newest first, filtered by thread, turn and states, with a limit', () => {
    const jobs = setup();
    jobs.insert({ job: job(1, { state: 'done' }), resolved, key: HASH('1'), warnings: [] });
    jobs.insert({ job: job(2), resolved, key: HASH('2'), warnings: [] });
    jobs.insert({ job: job(3, { state: 'running' }), resolved, key: HASH('3'), warnings: [] });

    expect(jobs.list({}).map((one) => one.seed)).toEqual([3, 2, 1]);
    expect(jobs.list({ states: ['queued', 'running'] }).map((one) => one.seed)).toEqual([3, 2]);
    expect(jobs.list({ states: [] })).toEqual([]);
    expect(
      jobs.list({ threadId: 'thr_aaaaaaaaaa', turnId: 'trn_aaaaaaaaaa', limit: 1 }),
    ).toHaveLength(1);
    expect(jobs.list({ turnId: 'trn_zzzzzzzzzz' })).toEqual([]);
    expect(jobs.list({ projectId: 'prj_aaaaaaaaaa' })).toHaveLength(3);
    expect(jobs.list({ projectId: 'prj_zzzzzzzzzz' })).toEqual([]);
  });
});
