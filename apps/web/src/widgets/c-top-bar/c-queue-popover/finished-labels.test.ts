import { describe, expect, it } from 'vitest';

import { w } from '../../../shared/i18n/index.ts';
import { fakeId, fakeJob } from '../../../testing/fake-gallery.ts';
import { FINISHED_WORDS, finishedView } from './finished-labels.ts';

import type { RowContext } from './queue-labels.ts';
import type { FinishedRecord } from '../../../shared/lib/index.ts';

const context: RowContext = {
  paused: false,
  engineState: 'ready',
  openProjectId: fakeId('prj', 1) as RowContext['openProjectId'],
  projectName: () => undefined,
  modelName: (id) => (id === 'stub' ? 'Stub model' : id),
  nowMs: 0,
  frozen: false,
};
const record = (overrides: Record<string, unknown>, at: number): FinishedRecord => ({
  job: fakeJob(overrides),
  at,
  side: 'normal',
});

describe('the finished jobs as rows', () => {
  it('lists the newest first, each in the words of its queue row, with a × in the right box', () => {
    const rows = finishedView(
      [
        record({ state: 'done', prompt: 'a fox' }, Date.parse('2026-10-18T10:00:00.000Z')),
        record({ state: 'done', mode: 'cutout' }, Date.parse('2026-10-18T10:05:00.000Z')),
      ],
      context,
    );
    expect(rows.map((row) => row.text)).toEqual([
      w().web.entities.frame.job.procedure.cutout,
      'a fox',
    ]);
    for (const row of rows) {
      expect(row.button).toMatchObject({ icon: 'close', label: FINISHED_WORDS.remove });
      expect(row.dead).toBe(false);
    }
  });

  it('hangs the thumbnail of the frame a job made, and none for a job without one', () => {
    const rows = finishedView(
      [
        record({ state: 'done', frameId: 'frm_0123456789' }, 1000),
        record({ state: 'failed' }, 2000),
      ],
      context,
    );
    expect(rows.map((row) => row.thumb)).toEqual([null, 'frm_0123456789']);
  });

  it('dims a failed job and says so in its hover; a blank prompt reads as its model', () => {
    const [failed, done] = finishedView(
      [record({ state: 'done' }, 1), record({ state: 'failed', prompt: 'x' }, 2)].reverse(),
      context,
    );
    expect(failed?.undone).toBe(false);
    expect(failed?.text).toBe('Stub model');
    expect(done?.undone).toBe(true);
    expect(done?.tip.flat()).toContain(FINISHED_WORDS.failed);
  });

  it('gives a failed job’s time line the reason from its error code, never the studio’s English', () => {
    const [oom, other] = finishedView(
      [
        record(
          {
            state: 'failed',
            error: {
              code: 'ENGINE_FAILED',
              message: 'CUDA out of memory',
              details: { kind: 'oom' },
            },
          },
          Date.parse('2026-10-18T10:05:00.000Z'),
        ),
        record(
          { state: 'failed', error: { code: 'INTERNAL', message: 'boom' } },
          Date.parse('2026-10-18T10:00:00.000Z'),
        ),
      ].reverse(),
      context,
    );
    const failure = w().web.entities.frame.job.failure;
    expect(oom?.time.startsWith(`${failure.outOfMemory}, `)).toBe(true);
    expect(other?.time.startsWith(`${failure.failed}, `)).toBe(true);
    expect([oom?.time, other?.time].join(' ')).not.toMatch(/boom|CUDA/);
  });
});
