import { describe, expect, it } from 'vitest';

import { frameFixture, modelInfoFixture } from '../../testing/fixtures.ts';
import { refineModeOf, refineProfileOf, refineRequest } from '@onart/contracts';

describe('refineRequest', () => {
  it('carries the frame’s style apart from its prompt, and none when it had none', () => {
    const styled = frameFixture('frm_0000000001', { style: 'watercolour' });
    expect(refineRequest(styled, 'img2img')).toMatchObject({
      prompt: 'a fox in snow',
      style: 'watercolour',
    });
    expect(refineRequest(frameFixture('frm_0000000001'), 'img2img')).not.toHaveProperty('style');
  });
});

describe('refineModeOf', () => {
  it('is the image-to-image mode of a model that has the detail profile', () => {
    expect(refineModeOf(modelInfoFixture())).toBe('img2img');
  });

  it('refines at the profile its manifest names, `detail` when it names none', () => {
    const model = modelInfoFixture();
    const ultra = {
      ...model,
      refine: { to: 'ultra' },
      profiles: model.profiles.map((one) => ({
        ...one,
        name: one.name === 'detail' ? 'ultra' : one.name,
      })),
    };
    expect(refineProfileOf(model)).toBe('detail');
    expect(refineProfileOf(ultra)).toBe('ultra');
    expect(refineModeOf(ultra)).toBe('img2img');
    expect(refineModeOf({ ...ultra, refine: undefined })).toBeNull();
  });

  it('is null without a detail profile, without a model, or without an image-to-image mode', () => {
    expect(refineModeOf(modelInfoFixture(['sketch', 'standard']))).toBeNull();
    expect(refineModeOf(undefined)).toBeNull();
    const text = modelInfoFixture();
    expect(
      refineModeOf({ ...text, modes: text.modes.filter((mode) => !mode.inputs.init) }),
    ).toBeNull();
  });

  it('skips a mask mode, which takes an init image too and is refused with no mask', () => {
    const model = modelInfoFixture();
    const plain = model.modes.filter((mode) => !mode.inputs.init);
    const [init] = model.modes.filter((mode) => mode.inputs.init);
    if (init === undefined) {
      throw new Error('the fixture has an image-to-image mode');
    }
    const inpaint = { ...init, name: 'inpaint', inputs: { ...init.inputs, mask: true } };
    // the mask mode stands before the plain one, as an inpainting manifest may list them
    expect(refineModeOf({ ...model, modes: [...plain, inpaint, init] })).toBe(init.name);
    expect(refineModeOf({ ...model, modes: [...plain, inpaint] })).toBeNull();
  });

  it('skips a mode that needs references', () => {
    const model = modelInfoFixture();
    const needsRefs = {
      ...model,
      modes: model.modes.map((mode) =>
        mode.inputs.init ? { ...mode, inputs: { ...mode.inputs, refs: { min: 1, max: 3 } } } : mode,
      ),
    };
    expect(refineModeOf(needsRefs)).toBeNull();
  });
});
