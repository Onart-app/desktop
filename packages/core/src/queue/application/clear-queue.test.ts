import { describe, expect, it } from 'vitest';

import { makeMemoryJobs } from '../testing/index.ts';
import { makeClearQueue } from './clear-queue.ts';

import type { Job, JobId, ResolvedJob, Turn, TurnId } from '@onart/contracts';

const job = (n: number, turnId: string, seed: number): Job => ({
  id: `job_000000000${String(n)}`,
  turnId: turnId as TurnId,
  projectId: 'prj_aaaaaaaaaa',
  threadId: 'thr_aaaaaaaaaa',
  author: 'user',
  model: 'm',
  mode: 't2i',
  seed,
  state: 'queued',
  priority: 10,
  attempts: 0,
  createdAt: '2026-10-16T12:00:00.000Z',
});

const generateTurn = (id: string, prompt: string): Turn => ({
  kind: 'generate',
  id: id as TurnId,
  projectId: 'prj_aaaaaaaaaa',
  threadId: 'thr_aaaaaaaaaa',
  author: 'user',
  createdAt: '2026-10-16T12:00:00.000Z',
  request: {
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    model: 'm',
    mode: 't2i',
    prompt,
    seeds: [1],
  },
  jobIds: [],
});

describe('makeClearQueue', () => {
  it('groups the cancelled jobs by turn in lane order with their seeds and requests', async () => {
    const jobs = makeMemoryJobs();
    const all = [
      job(1, 'trn_aaaaaaaaaa', 11),
      job(2, 'trn_bbbbbbbbbb', 22),
      job(3, 'trn_aaaaaaaaaa', 33),
    ];
    for (const one of all) {
      jobs.insert({ job: one, resolved: {} as ResolvedJob, key: 'k', warnings: [] });
    }
    const turns = new Map([
      ['trn_aaaaaaaaaa', generateTurn('trn_aaaaaaaaaa', 'first')],
      ['trn_bbbbbbbbbb', generateTurn('trn_bbbbbbbbbb', 'second')],
    ]);
    const order: JobId[] = ['job_0000000002', 'job_0000000001', 'job_0000000003'];
    const clear = makeClearQueue({
      jobs,
      turns: { findById: (id) => turns.get(id) },
      scheduler: { cancelPending: () => order },
    });

    const { turns: answer } = await clear();

    expect(
      answer.map((item) => [
        item.kind,
        item.turnId,
        item.kind === 'generate' ? item.seeds : [],
        item.kind === 'generate' ? item.request.prompt : '',
      ]),
    ).toEqual([
      ['generate', 'trn_bbbbbbbbbb', [22], 'second'],
      ['generate', 'trn_aaaaaaaaaa', [11, 33], 'first'],
    ]);
  });

  it('marks a generation turn whose jobs made a version of a card, which its stored request no longer says', async () => {
    const jobs = makeMemoryJobs();
    const version = { ...job(1, 'trn_aaaaaaaaaa', 11), cardId: 'crd_aaaaaaaaaa' as never };
    for (const one of [version, job(2, 'trn_bbbbbbbbbb', 22)]) {
      jobs.insert({ job: one, resolved: {} as ResolvedJob, key: 'k', warnings: [] });
    }
    const turns = new Map([
      ['trn_aaaaaaaaaa', generateTurn('trn_aaaaaaaaaa', 'refine')],
      ['trn_bbbbbbbbbb', generateTurn('trn_bbbbbbbbbb', 'plain')],
    ]);
    const clear = makeClearQueue({
      jobs,
      turns: { findById: (id) => turns.get(id) },
      scheduler: { cancelPending: () => ['job_0000000001', 'job_0000000002'] },
    });

    const { turns: answer } = await clear();

    expect(answer.map((item) => item.kind === 'generate' && item.asVersion)).toEqual([
      true,
      undefined,
    ]);
  });

  it('leaves a cancelled batch’s undo without asVersion: its seeds go back into the turn, which holds the card', async () => {
    const jobs = makeMemoryJobs();
    const batch = {
      ...job(1, 'trn_aaaaaaaaaa', 11),
      cardId: 'crd_aaaaaaaaaa' as never,
      batch: true as const,
    };
    jobs.insert({ job: batch, resolved: {} as ResolvedJob, key: 'k', warnings: [] });
    const turns = new Map([['trn_aaaaaaaaaa', generateTurn('trn_aaaaaaaaaa', 'four')]]);
    const clear = makeClearQueue({
      jobs,
      turns: { findById: (id) => turns.get(id) },
      scheduler: { cancelPending: () => ['job_0000000001'] },
    });

    const { turns: answer } = await clear();

    expect(answer).toEqual([expect.objectContaining({ kind: 'generate', seeds: [11] })]);
    expect(answer[0]).not.toHaveProperty('asVersion');
  });

  it('lists a post-processing turn with its stored request, in lane order among the generations', async () => {
    const jobs = makeMemoryJobs();
    for (const one of [job(1, 'trn_aaaaaaaaaa', 11), job(2, 'trn_pppppppppp', 5)]) {
      jobs.insert({ job: one, resolved: {} as ResolvedJob, key: 'k', warnings: [] });
    }
    const request = { frameId: 'frm_aaaaaaaaaa', kind: 'upscale-2048' } as const;
    const post: Turn = {
      kind: 'postprocess',
      id: 'trn_pppppppppp',
      projectId: 'prj_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
      author: 'user',
      createdAt: '2026-10-16T12:00:00.000Z',
      request,
      jobIds: [],
    };
    const turns = new Map<string, Turn>();
    turns.set('trn_aaaaaaaaaa', generateTurn('trn_aaaaaaaaaa', 'first'));
    turns.set('trn_pppppppppp', post);
    const clear = makeClearQueue({
      jobs,
      turns: { findById: (id) => turns.get(id) },
      scheduler: { cancelPending: () => ['job_0000000002', 'job_0000000001'] },
    });

    const { turns: answer } = await clear();

    expect(answer).toEqual([
      { kind: 'postprocess', turnId: 'trn_pppppppppp', request },
      expect.objectContaining({ kind: 'generate', turnId: 'trn_aaaaaaaaaa', seeds: [11] }),
    ]);
  });

  it('answers an empty list when nothing waited, and skips turns that are unknown', async () => {
    const jobs = makeMemoryJobs();
    jobs.insert({
      job: job(1, 'trn_cccccccccc', 5),
      resolved: {} as ResolvedJob,
      key: 'k',
      warnings: [],
    });
    const none = makeClearQueue({
      jobs,
      turns: { findById: () => undefined },
      scheduler: { cancelPending: () => [] },
    });
    const skipped = makeClearQueue({
      jobs,
      turns: { findById: () => undefined },
      scheduler: { cancelPending: () => ['job_0000000001'] },
    });

    expect(await none()).toEqual({ turns: [] });
    expect(await skipped()).toEqual({ turns: [] });
  });
});
