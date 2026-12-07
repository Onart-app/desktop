import { describe, expect, it } from 'vitest';

import { qwenInfo, stubInfo } from '../../testing/fake-models.ts';
import { frameFixture } from '../../testing/fixtures.ts';
import { otherModelChoices } from './other-model.ts';

import type { RequestSource } from './frame-request.ts';
import type { FrameId } from '@onart/contracts';

const ID = 'frm_000000000a' as FrameId;

/** A stub frame's request, with the pictures `over` adds. */
const sourceOf = (over: Record<string, unknown> = {}): RequestSource => ({
  frame: frameFixture(ID, { model: 'stub', mode: 'pattern' }),
  request: {
    projectId: 'prj_0000000001',
    threadId: 'thr_0000000001',
    model: 'stub',
    mode: 'pattern',
    prompt: 'a fox',
    ...over,
  },
  own: false,
});

describe('the models «Той самий кадр на іншій моделі» offers', () => {
  it('lists the others in the list’s order and leaves the frame’s own out', () => {
    const choices = otherModelChoices([qwenInfo(), stubInfo()], stubInfo().id, sourceOf());
    expect(choices.map((choice) => choice.id)).toEqual([qwenInfo().id]);
    expect(choices[0]).not.toHaveProperty('reason');
  });

  it('stands a model that has no place for the frame’s pictures disabled with the reason', () => {
    // Qwen has no mode that repaints the area under a mask
    const source = sourceOf({ init: 'frm_000000000b', mask: 'frm_000000000c' });
    const [choice] = otherModelChoices([stubInfo(), qwenInfo()], stubInfo().id, source);
    expect(choice?.id).toBe(qwenInfo().id);
    expect(choice).toHaveProperty('reason');
  });

  it('refuses none while the frame’s request is not read yet', () => {
    const [choice] = otherModelChoices([qwenInfo()], stubInfo().id, undefined);
    expect(choice).not.toHaveProperty('reason');
  });
});
