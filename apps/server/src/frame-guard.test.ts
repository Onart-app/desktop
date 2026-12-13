import { AppError } from '@onart/contracts';
import { makeUpdateGate } from '@onart/core';
import { describe, expect, it, vi } from 'vitest';

import { guardFrameActions } from './frame-guard.ts';

import type { MoveGallery } from '@onart/core';

/** Every action of `makeFrameActions` as a spy that answers an empty result. */
const spies = () => ({
  voteFrames: vi.fn(() => Promise.resolve({ items: [] })),
  favoriteFrames: vi.fn(() => Promise.resolve({ items: [] })),
  trashFrames: vi.fn(() => Promise.resolve({ items: [] })),
  restoreFrames: vi.fn(() => Promise.resolve({ items: [] })),
  moveFrames: vi.fn(() => Promise.resolve({ items: [] })),
  orderFrames: vi.fn(() => Promise.resolve({ items: [] })),
  duplicateFrames: vi.fn(() => Promise.resolve({ items: [] })),
  cropFrame: vi.fn(),
  cropCanvas: vi.fn(),
  cropCheck: vi.fn(),
  arrangeFrames: vi.fn(() => Promise.resolve({ was: [] })),
  purgeFrames: vi.fn(() => Promise.resolve({ purged: 0, ids: [] })),
  commentFrame: vi.fn(),
  setMainFrame: vi.fn(),
  detachFrame: vi.fn(),
  purgeProject: vi.fn(),
  trashProject: vi.fn(),
  endTombstone: vi.fn(),
  exclusive: vi.fn(),
});

/** A gallery move that holds (`moving`: every guarded call is a CONFLICT) or is idle (the call goes through). */
const gallery = (moving: boolean): MoveGallery =>
  ({
    guard: <T>(work: () => T): T => {
      if (moving) {
        throw new AppError('CONFLICT', 'The gallery is being moved', {
          details: { reason: 'moving' },
        });
      }
      return work();
    },
  }) as MoveGallery;

const INPUT = { ids: ['frm_0123456789'] } as never;

describe('guardFrameActions and the update’s door', () => {
  it('refuses a copy of a session frame and a move into the session as updating while the act copies, and lets a normal project’s through', async () => {
    const raw = spies();
    const updating = makeUpdateGate();
    const session = (id: string) => id === 'prj_0123456789' || id === 'frm_0123456789';
    const guarded = guardFrameActions(raw, gallery(false), { updating, hidden: session });
    updating.follow({ state: 'copying' });

    const refused = [
      guarded.duplicateFrames({ ids: ['frm_0123456789'] } as never),
      guarded.moveFrames({ ids: ['frm_9876543210'], projectId: 'prj_0123456789' } as never),
    ];
    for (const call of refused) {
      await expect(call).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'updating' },
      });
    }
    await guarded.moveFrames({ ids: ['frm_9876543210'], projectId: 'prj_9876543210' } as never);

    expect(raw.duplicateFrames).not.toHaveBeenCalled();
    expect(raw.moveFrames).toHaveBeenCalledTimes(1);
  });
});

describe('guardFrameActions (6.6b, 3.51)', () => {
  it('refuses every action that changes files or the index with CONFLICT moving while the gallery moves', () => {
    const raw = spies();
    const guarded = guardFrameActions(raw, gallery(true), {
      updating: makeUpdateGate(),
      hidden: () => false,
    });
    const calls = [
      () => guarded.voteFrames(INPUT),
      () => guarded.favoriteFrames(INPUT),
      () => guarded.trashFrames(INPUT),
      () => guarded.restoreFrames(INPUT),
      () => guarded.moveFrames({ ids: ['frm_0123456789'], projectId: 'prj_0123456789' }),
      () => guarded.orderFrames({ frameIds: ['frm_0123456789'], to: 'first' }),
      () => guarded.duplicateFrames(INPUT),
      () => guarded.cropFrame(INPUT),
      () => guarded.cropCanvas(INPUT),
      () => guarded.cropCheck(INPUT),
      () => guarded.arrangeFrames({ projectId: 'prj_0123456789', by: 'time' }),
      () => guarded.purgeFrames(INPUT),
      () => guarded.commentFrame(INPUT),
      () => guarded.setMainFrame(INPUT),
      () => guarded.detachFrame(INPUT),
    ];
    for (const call of calls) {
      expect(call).toThrow(
        expect.objectContaining({ code: 'CONFLICT', details: { reason: 'moving' } }),
      );
    }
    expect(Object.values(raw).every((spy) => spy.mock.calls.length === 0)).toBe(true);
  });
});
