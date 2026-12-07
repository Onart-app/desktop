import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteTurnFeed } from './turn-feed.ts';
import { makeSqliteTurns } from './turn-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Turn } from '@onart/contracts';
import type { Clock } from '@onart/core';

const AT = '2026-10-16T12:00:00.000Z';
const clock: Clock = { now: () => new Date(AT) };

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
    prompt: 'a coin',
    seeds: [1, 2],
  },
  jobIds: ['job_aaaaaaaaaa', 'job_bbbbbbbbbb'],
};

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-turn-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  makeSqliteProjects(database.db).insert({
    id: 'prj_aaaaaaaaaa',
    slug: 'fern',
    name: 'fern',
    workspaceId: MAIN_WORKSPACE_ID,
    outputRoot: pathPairFromWindows('E:\\out'),
    createdAt: AT,
  });
  makeSqliteThreads(database.db).insert({
    id: 'thr_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    slug: 'main',
    createdAt: AT,
  });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeSqliteTurns appendJobs', () => {
  it('grows the job ids in order, the feed carries them, and the request stays as stored', () => {
    const turns = makeSqliteTurns(database.db);
    turns.insert(turn);

    turns.appendJobs('trn_aaaaaaaaaa', ['job_cccccccccc', 'job_dddddddddd']);

    const grown = { ...turn, jobIds: [...turn.jobIds, 'job_cccccccccc', 'job_dddddddddd'] };
    expect(turns.findById('trn_aaaaaaaaaa')).toEqual(grown);
    const item = makeSqliteTurnFeed(database.db).page({ projectId: 'prj_aaaaaaaaaa' }).items[0];
    expect(item).toMatchObject({ kind: 'generate', turn: grown });
    expect(() => {
      turns.appendJobs('trn_cccccccccc', ['job_eeeeeeeeee']);
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);
  });
});
