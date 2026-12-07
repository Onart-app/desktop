import { w } from '../../shared/i18n/index.ts';
import { describe, expect, it } from 'vitest';

import { ActRefused } from '../../shared/lib/index.ts';
import {
  EngineMissingRefused,
  isEngineMissingRefusal,
  trashFailureText,
  trashFlip,
  trashPartialText,
  unreachableIds,
} from './frame-refusal.ts';

const inUse = (ids: string[]) => ({ data: { reason: 'in-use', ids } });

describe('what «У кошик» says when it fails', () => {
  it('names the frame a job reads for one frame, and how many of the batch for a batch', () => {
    expect(trashFailureText(inUse(['frm_00000000a1']), 1)).toBe(
      w().web.features.frameActions.holdInUse,
    );
    expect(trashFailureText(inUse(['frm_00000000a1', 'frm_00000000a2']), 5)).toBe(
      w().web.features.frameActions.inWork(2, 5),
    );
  });

  it('falls back to the one line when a refusal does not count the frames, and for any other failure', () => {
    expect(trashFailureText({ data: { reason: 'in-use' } }, 3)).toBe(
      w().web.features.frameActions.holdInUse,
    );
    expect(trashFailureText(new Error('boom'), 3)).toBe(w().web.features.frameActions.trashFailed);
  });

  it('says so when the frames’ drive is not there, or their move waits to be put back', () => {
    const lines = w().web.shared.lib.conflictLines;
    expect(trashFailureText({ data: { reason: 'unreachable' } }, 2)).toBe(lines.unreachable);
    expect(trashFailureText({ data: { reason: 'unsettled' } }, 2)).toBe(lines.unsettled);
  });

  it('gives a history flip refused for a waiting move its own words', async () => {
    await expect(
      trashFlip(1, () =>
        Promise.reject(Object.assign(new Error('refused'), { data: { reason: 'unsettled' } })),
      ),
    ).rejects.toThrow(w().web.shared.lib.conflictLines.unsettled);
  });

  it('says how many of the batch went when it failed halfway', () => {
    expect(trashPartialText(2, 4)).toBe(w().web.features.frameActions.inTrash(2, 4));
  });
});

describe('isEngineMissingRefusal', () => {
  it('is the studio’s engine door or the window’s own check, but not an install that is under way', () => {
    expect(isEngineMissingRefusal({ code: 'ENGINE_UNAVAILABLE' })).toBe(true);
    expect(
      isEngineMissingRefusal({ code: 'ENGINE_UNAVAILABLE', data: { reason: 'engine-missing' } }),
    ).toBe(true);
    expect(isEngineMissingRefusal(new EngineMissingRefused())).toBe(true);
    // the same words on another refusal are not the engine's
    expect(
      isEngineMissingRefusal(new ActRefused(w().web.shared.lib.engineWords.engineMissing)),
    ).toBe(false);
    expect(
      isEngineMissingRefusal({ code: 'ENGINE_UNAVAILABLE', data: { reason: 'engine-installing' } }),
    ).toBe(false);
    expect(isEngineMissingRefusal({ code: 'NOT_FOUND' })).toBe(false);
  });
});

describe('unreachableIds', () => {
  it('reads the frames of an unreachable refusal, and nothing from any other', () => {
    expect(unreachableIds({ data: { reason: 'unreachable', ids: ['frm_00000000a1'] } })).toEqual([
      'frm_00000000a1',
    ]);
    expect(unreachableIds({ data: { reason: 'unreachable' } })).toBeNull();
    expect(unreachableIds(inUse(['frm_00000000a1']))).toBeNull();
    expect(unreachableIds(new Error('boom'))).toBeNull();
  });
});
