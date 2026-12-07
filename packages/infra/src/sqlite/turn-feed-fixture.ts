import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach } from 'vitest';

import { makeSqliteFrames } from './frame-repository.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Frame, Turn } from '@onart/contracts';
import type { Clock, TurnFeedItem } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

// The shared fixture of the turn feed's tests: a database with two projects, and builders of turns, jobs and frames.

const clock: Clock = { now: () => new Date('2026-10-16T12:00:00.000Z') };
/** The time of every row the fixture writes. */
export const AT = '2026-10-16T12:00:00.000Z';

let dir: string;
let current: StudioDatabase | undefined;

/** The database of the running test; a test file reads it as `database.db`. */
export const database = {
  get db(): DatabaseSync {
    if (current === undefined) {
      throw new Error('No feed database: call useFeedDatabase() at the top of the test file');
    }
    return current.db;
  },
};

/** Registers the hooks that give every test of a file a fresh database with projects a and b, their threads and a second thread. */
export const useFeedDatabase = (): void => {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'infra-feed-'));
    current = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    const projects = makeSqliteProjects(current.db);
    const threads = makeSqliteThreads(current.db);
    for (const letter of ['a', 'b']) {
      projects.insert({
        id: `prj_${letter.repeat(10)}`,
        slug: `p${letter}`,
        name: letter,
        workspaceId: MAIN_WORKSPACE_ID,
        outputRoot: pathPairFromWindows('E:\\out'),
        createdAt: AT,
      });
      threads.insert({
        id: `thr_${letter.repeat(10)}`,
        projectId: `prj_${letter.repeat(10)}`,
        slug: 'red-scarf',
        createdAt: AT,
      });
    }
    threads.insert({
      id: 'thr_cccccccccc',
      projectId: 'prj_aaaaaaaaaa',
      slug: 'second',
      createdAt: AT,
    });
  });
  afterEach(() => {
    current?.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
};

/** The generation turns of a page, notes left out. */
export const generated = (page: { items: readonly TurnFeedItem[] }) =>
  page.items.flatMap((item) => (item.kind === 'generate' ? [item] : []));

/** The id of generation turn `n`. */
export const turnId = (n: number): `trn_${string}` => `trn_${String(n).padStart(10, '0')}`;
/** The id of job `k` of turn `n`. */
export const jobId = (n: number, k: number): `job_${string}` =>
  `job_${String(n * 10 + k).padStart(10, '0')}`;

/** A generate turn `n` of the user's, in project a's first thread unless `over` says otherwise; its jobs are `jobId(n, 1)` and `jobId(n, 2)`. */
export const generate = (
  n: number,
  over: { projectId?: string; threadId?: string; author?: string } = {},
): Turn =>
  ({
    kind: 'generate',
    id: turnId(n),
    projectId: over.projectId ?? 'prj_aaaaaaaaaa',
    threadId: over.threadId ?? 'thr_aaaaaaaaaa',
    author: over.author ?? 'user',
    createdAt: AT,
    request: {
      projectId: over.projectId ?? 'prj_aaaaaaaaaa',
      threadId: over.threadId ?? 'thr_aaaaaaaaaa',
      model: 'stub',
      mode: 'pattern',
      prompt: `prompt ${String(n)}`,
    },
    jobIds: [jobId(n, 1), jobId(n, 2)],
  }) as Turn;

/** Writes the two jobs of turn `n`: the first done, the second running. */
export const insertJobs = (
  n: number,
  projectId = 'prj_aaaaaaaaaa',
  threadId = 'thr_aaaaaaaaaa',
): void => {
  const insert = database.db.prepare(
    `INSERT INTO jobs (id, turn_id, project_id, thread_id, author, model, mode, seed, state, priority,
       attempts, progress, error, frame_id, key, resolved, warnings, created_at)
     VALUES (?, ?, ?, ?, 'user', 'stub', 'pattern', 1, ?, 10, 0, ?, NULL, NULL, 'k', '{}', '[]', ?)`,
  );
  insert.run(jobId(n, 1), turnId(n), projectId, threadId, 'done', null, AT);
  insert.run(
    jobId(n, 2),
    turnId(n),
    projectId,
    threadId,
    'running',
    JSON.stringify({ phase: 'running', step: 1, steps: 6 }),
    AT,
  );
};

/**
 * Writes frame `n * 10 + k` of turn `n` (512 × 640, mode `pattern`) into project a. With `version` it is a frame of that card:
 * the card's main unless `asMain` is false.
 */
export const insertFrame = (
  n: number,
  k: number,
  status: 'active' | 'trashed' = 'active',
  version?: { cardId: `frm_${string}`; asMain?: boolean },
): void => {
  const base = `t${String(n)}_${String(k)}`;
  const frame: Frame = {
    origin: 'generated',
    id: `frm_${String(n * 10 + k).padStart(10, '0')}`,
    key: String(n * 10 + k).padStart(64, '0'),
    imageSha256: 'c'.repeat(64),
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    turnId: turnId(n),
    jobId: jobId(n, k),
    author: 'user',
    model: 'stub',
    adapterVersion: '1',
    engineVersion: 'stub 1',
    mode: 'pattern',
    profile: 'standard',
    prompt: 'p',
    promptResolved: 'p',
    negative: '',
    seed: k,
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
      image: pathPairFromWindows(`E:\\out\\${base}.png`),
      sidecar: pathPairFromWindows(`E:\\out\\${base}.json`),
    },
    status,
    ...(version === undefined ? {} : { cardId: version.cardId }),
  };
  makeSqliteFrames(database.db).insert(frame, { asMain: version?.asMain ?? true });
};
