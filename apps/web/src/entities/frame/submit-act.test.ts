import { describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeFrame, fakeJob } from '../../testing/fake-gallery.ts';
import { fakeId } from '../../testing/fake-ids.ts';
import { submitFlips, submitLabel, submitNoteText } from './submit-act.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { SubmitPart } from './submit-act.ts';
import type { GenerationRequest, SubmitResult } from '@onart/contracts';

const TURN = fakeId('trn', 1);
const AGAIN = fakeId('trn', 2);
const request = { prompt: 'secret prompt', seeds: [1, 2] } as unknown as GenerationRequest;

const result = (overrides: Partial<SubmitResult> = {}): SubmitResult => ({
  turnId: TURN as SubmitResult['turnId'],
  jobIds: [
    fakeId('job', 1) as SubmitResult['jobIds'][number],
    fakeId('job', 2) as SubmitResult['jobIds'][number],
  ],
  cached: [],
  warnings: [],
  ...overrides,
});

/** A studio with one turn: two jobs (one running, one queued), the frames the turn made and a `cached` one that is older than it. */
function studio(frames = [fakeFrame()]) {
  const jobs = [fakeJob({ seed: 11 }), fakeJob({ seed: 22 })];
  const client = {
    jobs: {
      list: vi.fn(() => Promise.resolve(jobs)),
      cancel: vi.fn(() => Promise.resolve({ cancelled: [jobs[1]?.id] })),
    },
    frames: {
      list: vi.fn(() => Promise.resolve({ items: frames, nextCursor: null })),
      trash: vi.fn(() => Promise.resolve({ items: [] })),
      restore: vi.fn(() => Promise.resolve({ items: [] })),
      setMain: vi.fn(() => Promise.resolve({})),
    },
    generate: {
      submit: vi.fn(() =>
        Promise.resolve(result({ turnId: AGAIN as SubmitResult['turnId'], cached: [] })),
      ),
    },
    postprocess: { run: vi.fn() },
  };
  return {
    client,
    jobs,
    flips: (parts: SubmitPart[], session = false) =>
      submitFlips(client as unknown as StudioClient, parts, { session }),
  };
}

describe('the note of a submit', () => {
  it('says a file the engine reads itself and a bent request together', () => {
    const note = submitNoteText({ warnings: ['Size bent'], ownReads: ['hypernet.pt'] });
    expect(note).toContain('hypernet.pt');
    expect(note).toContain(submitNoteText({ warnings: ['Size bent'] }));
  });
});

describe('the undo of a submit', () => {
  it('cancels the turn and trashes the frames it made, each alone, never a frame a job answered from the cache', async () => {
    const made = fakeFrame();
    const older = fakeFrame();
    const { client, flips } = studio([made, older]);
    const { undo } = flips([
      {
        kind: 'generate',
        request,
        result: result({ cached: [{ jobId: fakeId('job', 3) as never, frameId: older.id }] }),
      },
    ]);
    await undo();
    expect(client.jobs.cancel).toHaveBeenCalledWith({ turnId: TURN });
    expect(client.frames.list).toHaveBeenCalledWith({ turnId: TURN, limit: 500 });
    expect(client.frames.trash).toHaveBeenCalledTimes(1);
    expect(client.frames.trash).toHaveBeenCalledWith({ ids: [made.id], versionOnly: true });
  });

  it('takes back every turn of a matrix act with one undo', async () => {
    const first = fakeFrame();
    const { client, flips } = studio([first]);
    const { undo } = flips([
      { kind: 'generate', request, result: result() },
      { kind: 'generate', request, result: result({ turnId: AGAIN as SubmitResult['turnId'] }) },
    ]);
    await undo();
    expect(client.jobs.cancel).toHaveBeenNthCalledWith(1, { turnId: TURN });
    expect(client.jobs.cancel).toHaveBeenNthCalledWith(2, { turnId: AGAIN });
    expect(client.frames.list).toHaveBeenCalledWith({ turnId: AGAIN, limit: 500 });
    expect(client.frames.trash).toHaveBeenCalledTimes(1);
  });

  it('only cancels in the anonymous session: a purge cannot come back', async () => {
    const { client, flips } = studio();
    await flips([{ kind: 'generate', request, result: result() }], true).undo();
    expect(client.jobs.cancel).toHaveBeenCalledTimes(1);
    expect(client.frames.trash).not.toHaveBeenCalled();
  });

  it('leaves the frames of a turn alone when the cancel fails', async () => {
    const { client, flips } = studio();
    client.jobs.cancel.mockRejectedValueOnce(new Error('offline'));
    await expect(flips([{ kind: 'generate', request, result: result() }]).undo()).rejects.toThrow();
    expect(client.frames.trash).not.toHaveBeenCalled();
  });
});

describe('the redo of a submit', () => {
  it('brings the trashed frames back and submits the cancelled jobs again as a new turn, which the next undo cancels', async () => {
    const made = fakeFrame();
    const { client, flips } = studio([made]);
    const { undo, redo } = flips([{ kind: 'generate', request, result: result() }]);
    await undo();
    await redo();
    expect(client.frames.restore).toHaveBeenCalledWith({ ids: [made.id] });
    // the cancelled job's own seed, the rest of the request as it was
    expect(client.generate.submit).toHaveBeenCalledWith({ ...request, seeds: [22] });
    client.jobs.cancel.mockClear();
    await undo();
    expect(client.jobs.cancel).toHaveBeenNthCalledWith(1, { turnId: TURN });
    expect(client.jobs.cancel).toHaveBeenNthCalledWith(2, { turnId: AGAIN });
  });

  it('resubmits a procedure as it was', async () => {
    const { client, flips } = studio([]);
    const procedure = { frameId: fakeId('frm', 5), kind: 'cutout' } as never;
    client.postprocess.run.mockResolvedValue(result({ turnId: AGAIN as SubmitResult['turnId'] }));
    const { undo, redo } = flips([{ kind: 'postprocess', request: procedure, result: result() }]);
    await undo();
    await redo();
    expect(client.postprocess.run).toHaveBeenCalledWith(procedure);
  });
});

describe('submit row', () => {
  it('names the act and how many frames, never the prompt', () => {
    const one: SubmitPart = {
      kind: 'generate',
      request,
      result: result({ jobIds: [fakeId('job', 1) as never] }),
    };
    expect(submitLabel('generate', [one])).toBe(w().common.generation);
    const label = submitLabel('rerun', [one, { ...one, result: result() }]);
    expect(label).toContain(w().web.entities.frame.submit.rerun);
    expect(label).toContain('3');
    expect(label).not.toContain('secret');
  });
});
