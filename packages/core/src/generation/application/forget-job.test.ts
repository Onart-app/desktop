import { describe, expect, it } from 'vitest';

import { makeEngineRegistry } from '../../engines/index.ts';
import { makeFakeAdapter, makeFakeEngine, makeMemoryJobs } from '../../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { forgetJob, forgetProjectJobs } from './forget-job.ts';

import type { EngineTrace } from '../../engines/index.ts';
import type { JobRecord } from '../../queue/index.ts';
import type {
  Job,
  JobState,
  PostProcessWork,
  ProjectId,
  ResolvedImage,
  ResolvedJob,
} from '@onart/contracts';

const SESSION: ProjectId = 'prj_sessionaaa';
const NORMAL: ProjectId = 'prj_normalaaaa';

const image = (sha: string): ResolvedImage => ({
  ref: 'ast_0000000001',
  sha256: sha.repeat(64),
  path: `E:\\in\\${sha}.png`,
  width: 64,
  height: 64,
});

let counter = 0;

/** A job record of `projectId` in `state` whose refs are `refs`. */
const recordOf = (projectId: ProjectId, state: JobState, refs: ResolvedImage[]): JobRecord => {
  counter += 1;
  const job: Job = {
    id: `job_00000000${String(counter).padStart(2, '0')}`,
    turnId: 'trn_aaaaaaaaaa',
    projectId,
    threadId: 'thr_aaaaaaaaaa',
    author: 'user',
    model: 'fake-model',
    mode: 't2i',
    seed: counter,
    state,
    priority: 10,
    attempts: 0,
    createdAt: '2026-10-29T10:00:00.000Z',
  };
  return { job, resolved: { refs } as ResolvedJob, key: 'k', warnings: [] };
};

/** The studio of fakes: the jobs, the fake engine behind the fake model, and the session's project. */
const setup = () => {
  const jobs = makeMemoryJobs();
  const engine = makeFakeEngine('fake', { writeOutput: () => undefined });
  const deps = {
    jobs,
    adapters: makeAdapterRegistry([makeFakeAdapter()]),
    engines: makeEngineRegistry([{ engine, version: '1', lock: 'l', usesGpu: false }]),
    leavesNoTrace: (projectId: ProjectId) => projectId === SESSION,
  };
  return { jobs, engine, deps };
};

describe('forgetJob: an ended job of the anonymous session leaves nothing in its engine', () => {
  it('forgets its staged inputs except one a queued normal job still stages', async () => {
    const { jobs, engine, deps } = setup();
    const ended = recordOf(SESSION, 'done', [image('a'), image('b')]);
    jobs.insert(ended);
    jobs.insert(recordOf(NORMAL, 'queued', [image('a')]));
    jobs.insert(recordOf(NORMAL, 'done', [image('b')])); // an ended job stages nothing any more

    await forgetJob(deps, ended);

    expect(engine.calls.forgotten).toEqual([
      { jobId: ended.job.id, inputs: [`${'b'.repeat(64)}.png`] },
    ]);
  });

  it('leaves a job of a normal project as it is', async () => {
    const { jobs, engine, deps } = setup();
    const normal = recordOf(NORMAL, 'done', [image('c')]);
    jobs.insert(normal);

    await forgetJob(deps, normal);

    expect(engine.calls.forgotten).toEqual([]);
  });
});

describe('forgetProjectJobs: the purge forgets every job of the session, in any state', () => {
  it('passes over a local procedure, which never reached an engine', async () => {
    const { jobs, engine, deps } = setup();
    jobs.insert({
      ...recordOf(SESSION, 'done', []),
      postprocess: { kind: 'whiten', source: image('w') } as PostProcessWork,
    });
    const failed: string[] = [];

    await forgetProjectJobs({ ...deps, onFailed: (id) => failed.push(id) }, SESSION);

    expect(failed).toEqual([]);
    expect(engine.calls.forgotten).toEqual([]);
  });

  it('forgets a job no run forgot — one cancelled while queued with the same ref — and keeps a name a normal job stages', async () => {
    const { jobs, engine, deps } = setup();
    const ran = recordOf(SESSION, 'done', [image('r')]);
    const neverRan = recordOf(SESSION, 'cancelled', [image('r'), image('n')]);
    jobs.insert(ran);
    jobs.insert(neverRan);
    jobs.insert(recordOf(NORMAL, 'queued', [image('n')]));
    const failed: string[] = [];

    await forgetProjectJobs({ ...deps, onFailed: (id) => failed.push(id) }, SESSION);

    const forgotten = [...engine.calls.forgotten].sort((a, b) => a.jobId.localeCompare(b.jobId));
    expect(forgotten).toEqual([
      { jobId: ran.job.id, inputs: [`${'r'.repeat(64)}.png`] },
      { jobId: neverRan.job.id, inputs: [`${'r'.repeat(64)}.png`] },
    ]);
    expect(failed).toEqual([]);
  });

  it('reads the names a normal job stages again before each forget: one queued meanwhile keeps its input', async () => {
    const { jobs, engine, deps } = setup();
    const first = recordOf(SESSION, 'done', [image('q')]);
    const second = recordOf(SESSION, 'done', [image('q')]);
    jobs.insert(first);
    jobs.insert(second);
    const racing = {
      ...engine,
      forget: async (trace: EngineTrace) => {
        await engine.forget?.(trace);
        if (engine.calls.forgotten.length === 1) {
          jobs.insert(recordOf(NORMAL, 'queued', [image('q')])); // a normal job becomes active mid-purge
        }
      },
    };
    const engines = makeEngineRegistry([
      { engine: racing, version: '1', lock: 'l', usesGpu: false },
    ]);

    await forgetProjectJobs({ ...deps, engines, onFailed: () => undefined }, SESSION);

    expect(engine.calls.forgotten.map((trace) => trace.inputs)).toEqual([
      [`${'q'.repeat(64)}.png`],
      [],
    ]);
  });

  it('tries every job, tells each failure, then throws so the purge keeps the rows', async () => {
    const { jobs, engine, deps } = setup();
    const first = recordOf(SESSION, 'failed', []);
    const second = recordOf(SESSION, 'done', []);
    jobs.insert(first);
    jobs.insert(second);
    let calls = 0;
    const flaky = {
      ...engine,
      forget: (trace: EngineTrace) => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new Error('engine gone'))
          : (engine.forget?.(trace) ?? Promise.resolve());
      },
    };
    const engines = makeEngineRegistry([
      { engine: flaky, version: '1', lock: 'l', usesGpu: false },
    ]);
    const failed: string[] = [];

    await expect(
      forgetProjectJobs({ ...deps, engines, onFailed: (id) => failed.push(id) }, SESSION),
    ).rejects.toThrow('engine gone');

    expect(calls).toBe(2);
    expect(failed).toHaveLength(1);
    expect(engine.calls.forgotten).toHaveLength(1);
  });
});
