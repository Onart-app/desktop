import { describe, expect, it } from 'vitest';

import { OTHER, PROJECT, frame, idOf } from '../../testing/frame-actions-world.ts';
import { makeMemoryFrames } from '../../testing/index.ts';
import { versionBaseOf } from './version-base.ts';

import type { Frame, GenerationRequest } from '@onart/contracts';

// The base of an asVersion request: which card it adds to, and what it is told when it cannot.

const request = (over: Partial<GenerationRequest>): GenerationRequest => ({
  projectId: PROJECT.id,
  threadId: 'thr_aaaaaaaaaa',
  model: 'fake-model',
  mode: 'edit',
  prompt: 'x',
  asVersion: true,
  ...over,
});

/** A repository holding `rows`, in that order. */
const holding = (...rows: Frame[]) => {
  const frames = makeMemoryFrames();
  for (const row of rows) {
    frames.insert(row);
  }
  return frames;
};

describe('versionBaseOf', () => {
  it('names the card of the init image, else of the first reference, and nothing without the flag', () => {
    const frames = holding(frame(1), frame(2, { cardId: idOf(1) }));

    expect(versionBaseOf(frames, request({ refs: [idOf(2)] }))).toEqual({
      cardId: idOf(1),
      warnings: [],
    });
    expect(versionBaseOf(frames, request({ init: idOf(1), refs: [idOf(2)] })).cardId).toBe(idOf(1));
    expect(versionBaseOf(frames, request({ refs: [idOf(2)], asVersion: undefined }))).toEqual({
      cardId: undefined,
      warnings: [],
    });
  });

  it('drops a base of another project with a warning, and refuses the rest before anything is stored', () => {
    const frames = holding(
      frame(1),
      frame(2, { projectId: OTHER.id }),
      frame(3, { status: 'trashed' }),
    );

    const foreign = versionBaseOf(frames, request({ refs: [idOf(2)] }));
    expect(foreign.cardId).toBeUndefined();
    expect(foreign.warnings).toEqual([expect.stringContaining('another project')]);
    const refused: [Partial<GenerationRequest>, string][] = [
      [{}, 'INVALID_INPUT'],
      [{ refs: ['ast_0000000001'] }, 'INVALID_INPUT'],
      [{ refs: [idOf(3)] }, 'INVALID_INPUT'],
      [{ refs: [idOf(9)] }, 'NOT_FOUND'],
    ];
    for (const [over, code] of refused) {
      expect(() => versionBaseOf(frames, request(over))).toThrow(expect.objectContaining({ code }));
    }
  });
});
