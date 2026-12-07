import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { updateView } from '../../entities/update/index.ts';
import { actLine } from './act-line.ts';

import type { UpdateAct, UpdateStatus } from '@onart/contracts';

const NEWER = {
  version: '0.8.0',
  notes: '',
  publishedAt: null,
  installer: { name: 'Onart-Setup-0.8.0.exe', url: 'u', bytes: 1 },
  hash: { name: 'Onart-Setup-0.8.0.exe.sha256', url: 'u', bytes: 1 },
};
const line = (act: UpdateAct, frames: number): string | undefined =>
  actLine(
    updateView({
      running: '0.7.8',
      repo: 'owner/name',
      checking: false,
      checkedAt: null,
      available: NEWER,
      problem: null,
      act,
    } satisfies UpdateStatus),
    '0.7.8',
    frames,
    w().web.widgets.cSettingsUpdate,
  );

describe('the line of an update that waits', () => {
  it('counts the frames it waits for and never names one by its id', () => {
    const waiting = line(
      {
        state: 'waiting',
        holds: [
          { kind: 'job', job: 'job_b8axm2m1xv' },
          { kind: 'queue', job: null },
        ],
      },
      3,
    );
    expect(waiting).toContain('3');
    expect(waiting).not.toContain('job_');
    // the running frame and the queued ones are one hold: said once
    expect(waiting?.match(/3/g)).toHaveLength(1);
  });

  it('says at least one frame while a frame holds it, whatever the queue says', () => {
    const waiting = line({ state: 'waiting', holds: [{ kind: 'job', job: 'job_b8axm2m1xv' }] }, 0);
    expect(waiting).toContain('1');
  });

  it('is no line at all while the act is at rest', () => {
    expect(line({ state: 'idle' }, 0)).toBeUndefined();
  });
});
