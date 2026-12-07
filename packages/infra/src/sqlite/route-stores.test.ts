import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase } from './open-database.ts';
import { routeStores } from './route-stores.ts';
import { makeSessionSlot } from './session-database.ts';
import { makeSplitStores } from './split-stores.ts';

import type { StudioDatabase } from './open-database.ts';
import type { SessionSlot } from './session-database.ts';
import type { SplitStores } from './split-stores.ts';
import type { Frame, Job, Project, ResolvedJob, Turn, Workspace } from '@onart/contracts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-16T12:00:00.000Z') };
const at = (minute: number): string => `2026-10-16T12:${String(minute).padStart(2, '0')}:00.000Z`;
/** A word that appears in nothing else: the session's prompt. */
const MARKER = 'zzqxmarkerqxzz';

const SESSION: Workspace = {
  id: 'wsp_s3ss10n000',
  name: 'Session',
  kind: 'anonymous',
  position: -1,
  createdAt: at(1),
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
};

const project = (
  id: string,
  slug: string,
  workspaceId: Project['workspaceId'],
  minute: number,
): Project => ({
  id: `prj_${id}`,
  slug,
  name: slug,
  workspaceId,
  outputRoot: pathPairFromWindows(`E:\\out\\${slug}`),
  createdAt: at(minute),
});
const REAL = project('n0rma1aaaa', 'real', MAIN_WORKSPACE_ID, 2);
const LIVE = project('s3ss10n000', 'anonymous-session', SESSION.id, 3);
/** The first six characters of the ids of a project's thread and turn (the id alphabet has no `i`, `l`, `o`). */
const tagOf = (of: Project): string => (of.id === REAL.id ? 'n0rma1' : 's3ss10');

const resolved = (jobId: ResolvedJob['jobId'], prompt: string): ResolvedJob => ({
  jobId,
  model: 'stub',
  adapterVersion: '1.0.0+stub',
  mode: 'pattern',
  profile: 'standard',
  prompt,
  promptResolved: prompt,
  negative: '',
  seed: 1,
  width: 64,
  height: 64,
  steps: 1,
  cfg: 1,
  transparent: false,
  refs: [],
  loras: [],
});

const job = (n: number, of: Project, minute: number): Job => ({
  id: `job_${String(n).repeat(10)}`,
  turnId: `trn_${tagOf(of)}aaaa`,
  projectId: of.id,
  threadId: `thr_${tagOf(of)}aaaa`,
  author: 'user',
  model: 'stub',
  mode: 'pattern',
  seed: n,
  state: 'queued',
  priority: 10,
  attempts: 0,
  createdAt: at(minute),
});

const frame = (n: number, of: Project, minute: number, prompt = 'a coin'): Frame => {
  const base = `${of.slug}_s${String(n)}`;
  const side = tagOf(of);
  return {
    origin: 'generated',
    id: `frm_${String(n).repeat(10)}`,
    key: String(n).repeat(64),
    imageSha256: 'c'.repeat(64),
    projectId: of.id,
    threadId: `thr_${side}aaaa`,
    turnId: `trn_${side}aaaa`,
    jobId: `job_${String(n).repeat(10)}`,
    author: 'user',
    model: 'stub',
    adapterVersion: '1.0.0+stub',
    engineVersion: 'stub 1',
    mode: 'pattern',
    profile: 'standard',
    prompt,
    promptResolved: prompt,
    negative: '',
    seed: n,
    width: 64,
    height: 64,
    steps: 1,
    cfg: 1,
    transparent: false,
    refs: [],
    loras: [],
    parentId: null,
    warnings: [],
    timings: { queueMs: 1, runMs: 2 },
    createdAt: at(minute),
    files: {
      image: pathPairFromWindows(`E:\\out\\${of.slug}\\${base}.png`),
      sidecar: pathPairFromWindows(`E:\\out\\${of.slug}\\${base}.json`),
    },
    status: 'active',
    comment: null,
  };
};

/** The rows a project needs before a job or a frame of it: its thread and its turn. */
const seedWork = (stores: SplitStores, of: Project, prompt: string): void => {
  const side = tagOf(of);
  stores.threads.insert({
    id: `thr_${side}aaaa`,
    projectId: of.id,
    slug: 'main',
    createdAt: at(4),
  });
  const turn: Turn = {
    kind: 'generate',
    id: `trn_${side}aaaa`,
    projectId: of.id,
    threadId: `thr_${side}aaaa`,
    author: 'user',
    createdAt: at(4),
    request: {
      projectId: of.id,
      threadId: `thr_${side}aaaa`,
      model: 'stub',
      mode: 'pattern',
      prompt,
      seeds: [1],
    },
    jobIds: [],
  };
  stores.turns.insert(turn);
};

let dir: string;
let studioDb: StudioDatabase;
let studio: SplitStores;
let slot: SessionSlot<SplitStores>;
let routed: SplitStores;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-routed-'));
  studioDb = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  studio = makeSplitStores(studioDb.db);
  slot = makeSessionSlot({ clock, build: makeSplitStores });
  routed = routeStores(studio, () => slot.current()?.built);
});
afterEach(() => {
  slot.close();
  studioDb.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A session over a normal project `real`: both projects, their threads and turns, written through the routing. */
const startSession = (): void => {
  slot.open();
  routed.workspaces.insert(SESSION);
  routed.projects.insert(REAL);
  routed.projects.insert(LIVE);
  seedWork(routed, REAL, 'a real coin');
  seedWork(routed, LIVE, `a coin, ${MARKER}`);
};

const rowsOf = (db: StudioDatabase, table: string): unknown[] =>
  db.db.prepare(`SELECT * FROM ${table}`).all();

describe('a session written through the routing', () => {
  it('lands in the session’s database alone: not one anonymous row, nor the marker, in studio.db', () => {
    startSession();
    routed.jobs.insert({
      job: job(1, LIVE, 5),
      resolved: resolved('job_1111111111', `a coin, ${MARKER}`),
      key: 'k1',
      warnings: [],
    });
    routed.frames.insert(frame(1, LIVE, 6, `a coin, ${MARKER}`));
    routed.pickJournal.append({
      frameId: 'frm_1111111111',
      threadId: 'thr_s3ss10aaaa',
      action: 'like',
      author: 'user',
      at: at(7),
    });

    for (const table of [
      'workspaces',
      'projects',
      'threads',
      'turns',
      'jobs',
      'frames',
      'pick_journal',
    ]) {
      expect(JSON.stringify(rowsOf(studioDb, table))).not.toMatch(/anonymous|Session|live|zzqx/);
    }
    expect(studio.projects.list().map((one) => one.slug)).toEqual(['real']);
    // the user's reads see both, the studio's own stores see the normal workspace alone
    expect(routed.projects.list().map((one) => one.slug)).toEqual(['real', 'anonymous-session']);
    expect(JSON.stringify(routed.frames.findById('frm_1111111111'))).toContain(MARKER);
    expect(routed.jobs.findById('job_1111111111')?.prompt).toContain(MARKER);
    expect(routed.pickJournal.newestSeq({ projectId: LIVE.id })).toBe(1);
    expect(studio.frames.findById('frm_1111111111')).toBeUndefined();
  });

  it('never says a model has drawn: only a frame of the studio’s own database does', () => {
    startSession();
    routed.frames.insert(frame(1, LIVE, 6));
    expect(routed.frames.modelsDrawn(['stub'])).toEqual(new Set());
    routed.frames.insert(frame(2, REAL, 7));
    expect(routed.frames.modelsDrawn(['stub'])).toEqual(new Set(['stub']));
  });

  it('is gone with its database: a new session finds nothing of the last, the studio’s rows stay', () => {
    startSession();
    routed.frames.insert(frame(1, LIVE, 6));
    slot.close();

    expect(routed.projects.list().map((one) => one.slug)).toEqual(['real']);
    expect(routed.frames.findById('frm_1111111111')).toBeUndefined();
    expect(routed.workspaces.list().map((one) => one.kind)).toEqual(['normal']);
    slot.open();
    expect(routed.projects.list().map((one) => one.slug)).toEqual(['real']);
  });

  it('refuses the anonymous workspace while the session has no database, and puts nothing in studio.db', () => {
    expect(() => {
      routed.workspaces.insert(SESSION);
    }).toThrow(expect.objectContaining({ code: 'INTERNAL' }) as Error);
    expect(rowsOf(studioDb, 'workspaces')).toHaveLength(1);
  });
});

describe('lists over both databases', () => {
  it('merge in the repository’s own order: workspaces by position, projects oldest first, jobs newest first', () => {
    startSession();
    const newer = project('newaaaaaaa', 'newer', MAIN_WORKSPACE_ID, 9);
    routed.projects.insert(newer);
    routed.jobs.insert({
      job: job(1, REAL, 5),
      resolved: resolved('job_1111111111', 'a'),
      key: 'k1',
      warnings: [],
    });
    routed.jobs.insert({
      job: job(2, LIVE, 6),
      resolved: resolved('job_2222222222', 'b'),
      key: 'k2',
      warnings: [],
    });
    routed.jobs.insert({
      job: job(3, REAL, 7),
      resolved: resolved('job_3333333333', 'c'),
      key: 'k3',
      warnings: [],
    });

    expect(routed.workspaces.list().map((one) => one.id)).toEqual([MAIN_WORKSPACE_ID, SESSION.id]);
    expect(routed.projects.list().map((one) => one.slug)).toEqual([
      'real',
      'anonymous-session',
      'newer',
    ]);
    expect(routed.jobs.list({}).map((one) => one.id)).toEqual([
      'job_3333333333',
      'job_2222222222',
      'job_1111111111',
    ]);
    expect(routed.jobs.list({ limit: 2 }).map((one) => one.id)).toEqual([
      'job_3333333333',
      'job_2222222222',
    ]);
    // what an agent may see is the studio's alone
    expect(routed.jobs.list({ normalOnly: true }).map((one) => one.id)).toEqual([
      'job_3333333333',
      'job_1111111111',
    ]);
    expect(routed.jobs.list({ projectId: LIVE.id }).map((one) => one.id)).toEqual([
      'job_2222222222',
    ]);
  });

  it('page frames across both with one cursor: none twice, none lost, the newest first', () => {
    startSession();
    [
      [1, REAL, 10],
      [2, LIVE, 11],
      [3, REAL, 12],
      [4, LIVE, 13],
      [5, LIVE, 14],
    ].forEach(([n, of, minute]) => {
      routed.frames.insert(frame(n as number, of as Project, minute as number));
    });

    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = routed.frames.list({ limit: 2, cursor });
      seen.push(...page.items.map((one) => one.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);

    expect(seen).toEqual([5, 4, 3, 2, 1].map((n) => `frm_${String(n).repeat(10)}`));
    expect(routed.frames.list({ normalOnly: true }).items.map((one) => one.id)).toEqual([
      'frm_3333333333',
      'frm_1111111111',
    ]);
  });

  it('page the trash across both by when its frames entered it, with one cursor', () => {
    startSession();
    (
      [
        [1, REAL, 10, 500],
        [2, LIVE, 11, 100],
        [3, REAL, 12, 300],
        [4, LIVE, 13, 400],
        [5, REAL, 14, 200],
      ] as const
    ).forEach(([n, of, minute, trashedAt]) => {
      routed.frames.insert({ ...frame(n, of, minute), status: 'trashed', trashedAt });
    });

    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = routed.frames.list({ status: 'trashed', limit: 2, cursor });
      seen.push(...page.items.map((one) => one.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);

    expect(seen).toEqual([1, 4, 3, 5, 2].map((n) => `frm_${String(n).repeat(10)}`));
  });
});

describe('a frame moved out of the session', () => {
  it('is written to the project’s database first and dropped from the session’s, its job forgetting it', () => {
    startSession();
    routed.jobs.insert({
      job: job(1, LIVE, 5),
      resolved: resolved('job_1111111111', 'a'),
      key: 'k1',
      warnings: [],
    });
    const made = frame(1, LIVE, 6);
    routed.frames.insert(made);
    routed.jobs.update({ ...job(1, LIVE, 5), state: 'done', frameId: made.id });
    routed.pickJournal.append({
      frameId: made.id,
      threadId: 'thr_s3ss10aaaa',
      action: 'like',
      author: 'user',
      at: at(7),
    });
    const kept: Frame = {
      ...made,
      projectId: REAL.id,
      threadId: 'thr_n0rma1aaaa',
      turnId: 'trn_n0rma1aaaa',
    };

    routed.frames.relocate(kept);

    expect(studio.frames.findById(made.id)).toEqual(kept);
    expect(slot.current()?.built.frames.findById(made.id)).toBeUndefined();
    expect(routed.jobs.findById('job_1111111111')?.frameId).toBeUndefined();
    expect(slot.current()?.built.pickJournal.newestSeq()).toBe(0);
  });
});

describe('a project closed for its deletion', () => {
  it('keeps its calls in the database that holds it until it is removed', () => {
    startSession();
    routed.jobs.insert({
      job: job(1, LIVE, 5),
      resolved: resolved('job_1111111111', 'a'),
      key: 'k1',
      warnings: [],
    });

    routed.projects.close(LIVE.id);
    expect(routed.projects.findById(LIVE.id)).toBeUndefined();
    expect(routed.jobs.list({ projectId: LIVE.id }).map((one) => one.id)).toEqual([
      'job_1111111111',
    ]);

    routed.projects.remove(LIVE.id);
    expect(routed.jobs.list({ projectId: LIVE.id })).toEqual([]);
    expect(routed.projects.list().map((one) => one.slug)).toEqual(['real']);
  });
});
