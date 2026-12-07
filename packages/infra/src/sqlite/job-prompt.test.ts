import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteJobs } from './job-repository.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteTurns } from './turn-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Job, ResolvedImage, ResolvedJob } from '@onart/contracts';
import type { Clock, JobRecord } from '@onart/core';

const AT = '2026-10-16T12:00:00.000Z';
const clock: Clock = { now: () => new Date(AT) };

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-job-prompt-'));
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
    slug: 'red-scarf',
    createdAt: AT,
  });
  makeSqliteTurns(database.db).insert({
    kind: 'generate',
    id: 'trn_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    author: 'user',
    createdAt: AT,
    request: {
      projectId: 'prj_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
      model: 'stub',
      mode: 'pattern',
      prompt: 'p',
      seeds: [1],
    },
    jobIds: [],
  });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const resolved = (prompt: string): ResolvedJob => ({
  jobId: 'job_aaaaaaaaaa',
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

const job = (n: number): Job => ({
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
  createdAt: AT,
});

describe('Job.prompt', () => {
  it('names every job it reads by the first line of its resolved prompt, cut at a word', () => {
    const jobs = makeSqliteJobs(database.db);
    const long = `${'tiger '.repeat(20)}end`;
    jobs.insert({
      job: job(1),
      resolved: resolved(`\n  ${long}\nsecond`),
      key: 'k1',
      warnings: [],
    });

    const named = jobs.findById('job_1111111111')?.prompt;

    expect(named).toMatch(/^(tiger )+tiger…$/);
    expect(named?.length).toBeLessThanOrEqual(60);
    expect(jobs.list({}).find((item) => item.id === 'job_1111111111')?.prompt).toBe(named);
    expect(jobs.findRecord('job_1111111111')?.job.prompt).toBe(named);
  });

  it('leaves the prompt out for a blank one and does not store it back on update', () => {
    const jobs = makeSqliteJobs(database.db);
    jobs.insert({ job: job(2), resolved: resolved(' \n '), key: 'k2', warnings: [] });
    const read = jobs.findById('job_2222222222');
    expect(read?.prompt).toBeUndefined();

    jobs.update({ ...job(2), prompt: 'ignored', state: 'cancelled' });

    expect(jobs.findById('job_2222222222')).toMatchObject({ state: 'cancelled' });
    expect(jobs.findById('job_2222222222')?.prompt).toBeUndefined();
  });
});

describe('joinCard', () => {
  it('files a queued job into a request’s card for its frame and its read, and leaves a started job alone', () => {
    const jobs = makeSqliteJobs(database.db);
    jobs.insert({ job: job(5), resolved: resolved('p'), key: 'k5', warnings: [] });
    jobs.insert({
      job: { ...job(6), state: 'running' },
      resolved: resolved('p'),
      key: 'k6',
      warnings: [],
    });

    jobs.joinCard('job_5555555555', 'crd_aaaaaaaaaa');
    jobs.joinCard('job_6666666666', 'crd_aaaaaaaaaa');

    expect(jobs.findById('job_5555555555')).toMatchObject({
      cardId: 'crd_aaaaaaaaaa',
      batch: true,
    });
    expect(jobs.findRecord('job_5555555555')?.resolved).toMatchObject({
      cardId: 'crd_aaaaaaaaaa',
      batch: true,
    });
    expect(jobs.findById('job_6666666666')?.cardId).toBeUndefined();
    expect(jobs.findById('job_6666666666')?.batch).toBeUndefined();
  });
});

describe('Job.settled', () => {
  it('carries the size, steps, strength and LoRAs core settled, without the LoRAs’ hashes', () => {
    const jobs = makeSqliteJobs(database.db);
    const base = resolved('p');
    jobs.insert({
      job: job(4),
      resolved: {
        ...base,
        width: 1536,
        height: 1024,
        steps: 25,
        cfg: 4,
        loras: [{ name: 'style/ink.safetensors', sha256: 'a'.repeat(64), strength: 0.75 }],
      },
      key: 'k4',
      warnings: [],
    });

    expect(jobs.findById('job_4444444444')?.settled).toEqual({
      profile: 'standard',
      width: 1536,
      height: 1024,
      steps: 25,
      cfg: 4,
      loras: [{ name: 'style/ink.safetensors', strength: 0.75 }],
    });
  });
});

describe('Job.sourceFrameId', () => {
  it('names the frame a post-processing row works on, and is absent for a generation row', () => {
    const jobs = makeSqliteJobs(database.db);
    jobs.insert({
      job: job(3),
      resolved: resolved('p'),
      key: 'k3',
      warnings: [],
      postprocess: {
        kind: 'upscale-2048',
        source: {
          ref: 'frm_aaaaaaaaaa',
          sha256: 'a'.repeat(64),
          path: 'E:\\out\\a.png',
          width: 512,
          height: 512,
        },
        baseName: 'a_2048',
      },
    });
    jobs.insert({ job: job(4), resolved: resolved('p'), key: 'k4', warnings: [] });

    expect(jobs.findById('job_3333333333')?.sourceFrameId).toBe('frm_aaaaaaaaaa');
    expect(jobs.list({}).find((item) => item.id === 'job_3333333333')?.sourceFrameId).toBe(
      'frm_aaaaaaaaaa',
    );
    expect(jobs.findById('job_4444444444')?.sourceFrameId).toBeUndefined();
  });
});

describe('Job.reads', () => {
  it('names the frames a job reads (refs, init, mask, a named input, a procedure’s source), each once, and leaves out an upload', () => {
    const jobs = makeSqliteJobs(database.db);
    const image = (ref: ResolvedImage['ref']): ResolvedImage => ({
      ref,
      sha256: 'a'.repeat(64),
      path: 'E:\\out\\a.png',
      width: 512,
      height: 512,
    });
    jobs.insert({
      job: job(3),
      resolved: {
        ...resolved('p'),
        refs: [image('frm_aaaaaaaaaa'), image('ast_0000000001')],
        init: image('frm_aaaaaaaaaa'),
        mask: image('frm_bbbbbbbbbb'),
        images: { control: [image('frm_dddddddddd')] },
      },
      key: 'k3',
      warnings: [],
    });
    jobs.insert({
      job: job(4),
      resolved: resolved('p'),
      key: 'k4',
      warnings: [],
      postprocess: { kind: 'upscale-2048', source: image('frm_cccccccccc'), baseName: 'c_2048' },
    });
    jobs.insert({ job: job(5), resolved: resolved('p'), key: 'k5', warnings: [] });

    expect(jobs.findById('job_3333333333')?.reads).toEqual([
      'frm_aaaaaaaaaa',
      'frm_bbbbbbbbbb',
      'frm_dddddddddd',
    ]);
    expect(jobs.list({}).find((item) => item.id === 'job_4444444444')?.reads).toEqual([
      'frm_cccccccccc',
    ]);
    expect(jobs.findById('job_5555555555')?.reads).toBeUndefined();
  });
});

describe('Job.cardId', () => {
  it('names the card whose version a job makes, from its resolved parameters, and is absent otherwise', () => {
    const jobs = makeSqliteJobs(database.db);
    jobs.insert({
      job: job(6),
      resolved: { ...resolved('p'), cardId: 'frm_aaaaaaaaaa' },
      key: 'k6',
      warnings: [],
    });
    jobs.insert({ job: job(7), resolved: resolved('p'), key: 'k7', warnings: [] });

    expect(jobs.findById('job_6666666666')?.cardId).toBe('frm_aaaaaaaaaa');
    expect(jobs.list({}).find((item) => item.id === 'job_6666666666')?.cardId).toBe(
      'frm_aaaaaaaaaa',
    );
    expect(jobs.findRecord('job_6666666666')?.resolved.cardId).toBe('frm_aaaaaaaaaa');
    expect(jobs.findById('job_7777777777')?.cardId).toBeUndefined();
  });
});

describe('JobFilter.kind', () => {
  it('lists the user’s generation jobs only: a cutout and an agent’s job do not name the default model', () => {
    const jobs = makeSqliteJobs(database.db);
    const row = (n: number, over: Partial<Job>, postprocess?: JobRecord['postprocess']): void => {
      jobs.insert({
        job: { ...job(n), ...over },
        resolved: resolved('p'),
        key: `k${String(n)}`,
        warnings: [],
        ...(postprocess === undefined ? {} : { postprocess }),
      });
    };
    row(5, { model: 'qwen-image-2.1' });
    row(
      6,
      { model: 'stub' },
      {
        kind: 'upscale-2048',
        source: {
          ref: 'frm_aaaaaaaaaa',
          sha256: 'a'.repeat(64),
          path: 'E:\\out\\a.png',
          width: 512,
          height: 512,
        },
        baseName: 'a_2048',
      },
    );
    row(7, { author: 'agent:cli', model: 'stub' });

    const latest = jobs.list({ author: 'user', kind: 'generate', limit: 1 });

    expect(latest.map((item) => item.model)).toEqual(['qwen-image-2.1']);
  });
});
