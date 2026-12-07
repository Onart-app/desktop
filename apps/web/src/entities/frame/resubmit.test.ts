import { describe, expect, it, vi } from 'vitest';

import { fakeId } from '../../testing/fake-gallery.ts';
import { makeFakeQueue } from '../../testing/fake-queue.ts';
import { resubmitOf, sendResubmit } from './resubmit.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { SubmitResult } from '@onart/contracts';

const PROJECT = fakeId('prj', 1);

describe('resubmitOf', () => {
  it('sends a generation turn again with the cancelled seeds, keeping the rest of the request', () => {
    const queue = makeFakeQueue();
    const { turn } = queue.addTurn({
      projectId: PROJECT,
      prompt: 'a fox',
      author: 'agent:claude',
      states: ['queued', 'queued', 'queued'],
    });

    const resubmit = resubmitOf(turn, [7, 9]);

    expect(resubmit).toMatchObject({
      kind: 'generate',
      request: { prompt: 'a fox', author: 'agent:claude', model: 'stub', seeds: [7, 9] },
    });
  });

  it('sends a post-processing turn as it was', () => {
    const queue = makeFakeQueue();
    const { turn } = queue.addTurn({ projectId: PROJECT, postprocess: 'upscale-2048' });

    const resubmit = resubmitOf(turn, [1]);

    expect(resubmit).toEqual({
      kind: 'postprocess',
      request: { frameId: fakeId('frm', 1), kind: 'upscale-2048', author: 'user' },
    });
  });

  it('has nothing to send when no seed was cancelled, or for a note', () => {
    const queue = makeFakeQueue();
    const { turn } = queue.addTurn({ projectId: PROJECT });

    expect(resubmitOf(turn, [])).toBeNull();
    expect(resubmitOf({ kind: 'note' }, [1])).toBeNull();
  });
});

describe('sendResubmit', () => {
  it('sends through the procedure of its kind and hands the answer to onSent', async () => {
    const answer = { turnId: 'trn_1', jobIds: [], cached: [], warnings: [] } as SubmitResult;
    const submit = vi.fn(() => Promise.resolve(answer));
    const run = vi.fn(() => Promise.resolve(answer));
    const client = { generate: { submit }, postprocess: { run } } as unknown as StudioClient;
    const onSent = vi.fn();
    const queue = makeFakeQueue();
    const { turn } = queue.addTurn({ projectId: PROJECT, prompt: 'a fox' });
    const again = resubmitOf(turn, [3]);
    if (again === null) {
      throw new Error('a generation with a seed is sent again');
    }

    expect(await sendResubmit(client, again, onSent)).toBe(answer);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
    expect(onSent).toHaveBeenCalledWith(answer);
  });
});
