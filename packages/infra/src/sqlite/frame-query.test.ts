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
import type { Frame, FrameId, GeneratedFrame } from '@onart/contracts';
import type { Clock, FrameRepository, QueryTerm } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-11-02T12:00:00.000Z') };
const AT = '2026-11-02T12:00:00.000Z';
const idOf = (n: number): FrameId => `frm_${String(n).padStart(10, '0')}`;

let dir: string;
let database: StudioDatabase;
let frames: FrameRepository;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-query-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  makeSqliteProjects(database.db).insert({
    id: 'prj_aaaaaaaaaa',
    slug: 'a',
    name: 'a',
    workspaceId: MAIN_WORKSPACE_ID,
    outputRoot: pathPairFromWindows('E:\\a'),
    createdAt: AT,
  });
  makeSqliteThreads(database.db).insert({
    id: 'thr_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    slug: 'main',
    createdAt: AT,
  });
  frames = makeSqliteFrames(database.db);
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A generated frame of the project's thread; the file is named `f<n>`, the seed is `seed`. */
const frameOf = (n: number, over: Partial<GeneratedFrame> = {}): Frame => ({
  ...{ status: 'active', origin: 'generated', author: 'user', model: 'stub', mode: 'edit' },
  id: idOf(n),
  key: String(n).padStart(64, '0'),
  projectId: 'prj_aaaaaaaaaa',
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
  seed: 7,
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

/** The terms core would cut `text` into (`queryTerms`): the word folded, a whole number as a seed, the models core resolved for it. */
const termsOf = (text: string, models: readonly string[] = []): QueryTerm[] =>
  text
    .toLocaleLowerCase('uk')
    .split(' ')
    .map((word) => ({
      text: word,
      models,
      ...(/^\d+$/.test(word) ? { seed: Number(word) } : {}),
    }));

const found = (text: string, models: readonly string[] = []): string[] =>
  frames.list({ query: termsOf(text, models), status: 'active' }).items.map((frame) => frame.id);

/** Ukrainian search words as data: the match must fold the case of letters SQLite's own `lower()` does not know. */
const WORDS = {
  cat: 'кіт',
  redCat: 'КІТ рудий',
  catDog: 'кіт собака',
  picture: 'зображ',
} as const;

describe('frames.list query', () => {
  it('matches every word in any letter case, Cyrillic included, beyond the first page', () => {
    frames.insert(frameOf(1, { prompt: 'Рудий КІТ на даху' }));
    for (let n = 2; n <= 60; n += 1) {
      frames.insert(frameOf(n, { prompt: `пейзаж ${String(n)}` }));
    }
    frames.insert(frameOf(61, { prompt: 'кіт сидить' }));

    expect(found(WORDS.cat)).toEqual([idOf(61), idOf(1)]);
    expect(found(WORDS.redCat)).toEqual([idOf(1)]);
    expect(found(WORDS.catDog)).toEqual([]);
    // the match runs over the whole list, not the page asked for: a page of one has a next one
    const page = frames.list({ query: termsOf(WORDS.cat), status: 'active', limit: 1 });
    expect(page.items.map((frame) => frame.id)).toEqual([idOf(61)]);
    expect(page.nextCursor).not.toBeNull();
  });

  it('matches a seed whole, a model by the name the user reads, and the file name', () => {
    frames.insert(frameOf(1, { seed: 123456, model: 'qwen-image' }));
    frames.insert(frameOf(2, { seed: 99, model: 'other' }));

    expect(found('123456')).toEqual([idOf(1)]);
    expect(found('2345')).toEqual([]);
    expect(found(WORDS.picture, ['qwen-image'])).toEqual([idOf(1)]);
    expect(found('F2')).toEqual([idOf(2)]);
  });
});
