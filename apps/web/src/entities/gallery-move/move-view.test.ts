import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';

import { failedView, progressLine, progressValue } from './move-view.ts';

import type { GalleryMoveStatus } from '@onart/contracts';

/** The gallery's own statuses, which carry no `kind`. */
type MovingStatus = Extract<GalleryMoveStatus, { state: 'moving' }>;
type FailedStatus = Extract<GalleryMoveStatus, { state: 'failed' }>;

const GIB = 1024 ** 3;
const folders = { from: 'E:\\Old', to: 'F:\\New' };

const moving = (patch: Partial<MovingStatus> = {}): MovingStatus => ({
  state: 'moving',
  ...folders,
  phase: 'copying',
  files: 1240,
  filesDone: 412,
  bytes: Math.round(4 * GIB),
  bytesDone: Math.round(1 * GIB),
  ...patch,
});

describe('progressLine', () => {
  it('says «Перенесення» with the bytes done of the total and the percent while the files are copied', () => {
    expect(progressLine(moving())).toEqual({
      label: w().web.entities.galleryMove.moving,
      figures: [w().web.shared.lib.hubSlot.progress('1,0', '4,0GB'), '25%'],
    });
  });

  it('says only what it does while nothing is counted, and no figures', () => {
    const named = (phase: MovingStatus['phase']) =>
      progressLine(moving({ phase, files: 0, bytes: 0 }));
    expect(named('checking')).toEqual({
      label: w().web.entities.galleryMove.checking,
      figures: [],
    });
    expect(named('switching')).toEqual({
      label: w().web.entities.environment.llamaSteps.switch,
      figures: [],
    });
    expect(named('clearing')).toEqual({
      label: w().web.entities.galleryMove.clearing,
      figures: [],
    });
    expect(progressLine(moving({ files: 3, bytes: 0, bytesDone: 0 })).figures).toEqual([]);
  });
});

describe('progressValue', () => {
  it('follows the bytes, the files when there are no bytes, and is full while switching', () => {
    expect(progressValue(moving({ bytes: 200, bytesDone: 50 }))).toBe(0.25);
    expect(progressValue(moving({ bytes: 0, bytesDone: 0, files: 4, filesDone: 1 }))).toBe(0.25);
    expect(progressValue(moving({ bytes: 0, bytesDone: 0, files: 0, filesDone: 0 }))).toBe(0);
    expect(progressValue(moving({ phase: 'switching' }))).toBe(1);
    expect(progressValue(moving({ phase: 'clearing' }))).toBe(1);
  });
});

describe('failedView', () => {
  const failed: FailedStatus = {
    state: 'failed',
    ...folders,
    reason: 'raw english message',
    cause: 'copy',
    copied: 120,
  };

  it("words the cause itself and never shows the studio's line", () => {
    expect(failedView(failed).reason).toBe(w().web.entities.galleryMove.copyFailed);
    expect(failedView({ ...failed, cause: 'changed' }).reason).toBe(
      w().web.entities.galleryMove.changed,
    );
    expect(JSON.stringify(failedView(failed))).not.toContain('raw english');
  });

  it('offers the same pair again, and tells a stop from a break so a stop leaves no row', () => {
    expect(failedView(failed)).toMatchObject({
      stopped: false,
      retry: { from: 'E:\\Old', to: 'F:\\New' },
    });
    expect(failedView({ ...failed, cause: 'changed' }).stopped).toBe(false);
  });
});
