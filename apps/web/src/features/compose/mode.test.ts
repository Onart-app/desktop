import { describe, expect, it } from 'vitest';

import {
  baseOn,
  followsRef,
  needsPicture,
  ownStrength,
  pickMode,
  refLimit,
  takesReferences,
  usesMask,
} from './mode.ts';
import {
  builtEntryInfo,
  qwenInfo,
  stubInfo,
  withAreaMode,
  withGuidedMode,
} from '../../testing/fake-models.ts';

/** Qwen with a mode that repaints an area. */
const withArea = () => withAreaMode(qwenInfo());

describe('pickMode with a painted area', () => {
  it('picks the mode that takes an init image and a mask; the base is its init and the references follow', () => {
    expect(pickMode(withArea(), 1, true, { masked: true })).toMatchObject({
      mode: { name: 'repaint' },
      used: 1,
    });
    expect(pickMode(withArea(), 4, true, { masked: true })?.used).toBe(4);
    expect(pickMode(withArea(), 20, true, { masked: true })?.used).toBe(10);
  });

  it('is the plain pick without an area, without a base, or for a model with no such mode', () => {
    expect(pickMode(withArea(), 2, true)?.mode.name).toBe('edit');
    expect(pickMode(withArea(), 2, false, { masked: true })?.mode.name).toBe('ref');
    expect(pickMode(qwenInfo(), 2, true, { masked: true })?.mode.name).toBe('edit');
  });

  it('takes the frame’s size from the base, whatever the mode is called', () => {
    expect(followsRef(pickMode(withArea(), 1, true, { masked: true }))).toBe(true);
    expect(usesMask(pickMode(withArea(), 1, true, { masked: true }))).toBe(true);
    expect(usesMask(pickMode(withArea(), 1, true))).toBe(false);
  });
});

describe('pickMode', () => {
  it('uses the first text-only mode while there are no references', () => {
    expect(pickMode(qwenInfo(), 0, false)?.mode.name).toBe('t2i');
    expect(pickMode(stubInfo(), 0, false)?.mode.name).toBe('pattern');
    expect(pickMode(qwenInfo(), 0, true)?.used).toBe(0);
  });

  it('edits when the first reference is the base, else uses them as references', () => {
    expect(pickMode(qwenInfo(), 2, true)).toMatchObject({ mode: { name: 'edit' }, used: 2 });
    expect(pickMode(qwenInfo(), 2, false)).toMatchObject({ mode: { name: 'ref' }, used: 2 });
  });

  it('falls back to the first reference mode of a model with other names, never to init modes', () => {
    expect(pickMode(stubInfo(), 1, true)).toMatchObject({ mode: { name: 'remix' }, used: 1 });
    expect(pickMode(stubInfo(), 1, false)?.mode.name).toBe('remix');
  });

  it('ignores references beyond what the mode takes', () => {
    expect(pickMode(stubInfo(), 5, false)).toMatchObject({ mode: { name: 'remix' }, used: 3 });
  });

  it('ignores the references of a model whose modes take none', () => {
    const info = {
      ...qwenInfo(),
      modes: [{ name: 't2i', label: 'T', inputs: { refs: null, init: false, mask: false } }],
    };
    expect(pickMode(info, 3, true)).toMatchObject({ mode: { name: 't2i' }, used: 0 });
  });

  it('has no mode for a model of init-only modes', () => {
    const info = {
      ...qwenInfo(),
      modes: [{ name: 'img2img', label: 'I', inputs: { refs: null, init: true, mask: false } }],
    };
    expect(pickMode(info, 0, false)).toBeNull();
  });
});

describe('an edit-only model (no mode without a picture)', () => {
  const editOnly = () => {
    const info = qwenInfo();
    return { ...info, modes: info.modes.filter((mode) => mode.inputs.refs !== null) };
  };

  it('has no mode until a reference is set, and says it needs a picture meanwhile', () => {
    expect(pickMode(editOnly(), 0, false)).toBeNull();
    expect(needsPicture(editOnly(), 0)).toBe(true);
    expect(pickMode(editOnly(), 1, true)).toMatchObject({ mode: { name: 'edit' }, used: 1 });
    expect(needsPicture(editOnly(), 1)).toBe(false);
    expect(needsPicture(qwenInfo(), 0)).toBe(false);
  });

  it('asks for no picture when a mode runs on the prompt alone, its references being optional', () => {
    const hint = {
      name: 'hint',
      label: 'Hint',
      inputs: { refs: { min: 0, max: 2 }, init: false, mask: false },
    };
    const optional = { ...qwenInfo(), modes: [hint] };
    expect(needsPicture(optional, 0)).toBe(false);
    expect(pickMode(optional, 0, false)).toMatchObject({ mode: { name: 'hint' }, used: 0 });
  });
});

describe('a model that starts a frame from a picture and takes no references (a built entry)', () => {
  it('takes a picture in its zone, one, and it is the base whether or not the draft says so', () => {
    expect(takesReferences(builtEntryInfo())).toBe(true);
    expect(baseOn(builtEntryInfo(), false)).toBe(true);
    expect(baseOn(qwenInfo(), false)).toBe(false);
    expect(refLimit(pickMode(builtEntryInfo(), 1, false))).toBe(1);
  });

  it('starts from the picture in the image-to-image mode, takes its area for the area mode, and uses the first picture only', () => {
    expect(pickMode(builtEntryInfo(), 0, false)?.mode.name).toBe('t2i');
    expect(pickMode(builtEntryInfo(), 1, false)).toMatchObject({
      mode: { name: 'img2img' },
      used: 1,
    });
    expect(pickMode(builtEntryInfo(), 3, false)?.used).toBe(1);
    expect(pickMode(builtEntryInfo(), 1, false, { masked: true })?.mode.name).toBe('inpaint');
  });

  it('keeps the frame’s proportion on the picture’s until a shape is chosen, and offers «Сила зміни» at the mode’s own number', () => {
    const picked = pickMode(builtEntryInfo(), 1, false);
    expect(followsRef(picked)).toBe(true);
    expect(usesMask(picked)).toBe(false);
    expect(ownStrength(picked)).toBe(0.65);
    expect(ownStrength(pickMode(builtEntryInfo(), 1, false, { masked: true }))).toBeUndefined();
    expect(ownStrength(pickMode(builtEntryInfo(), 0, false))).toBeUndefined();
  });

  it('is Qwen’s edit until its base is made the start image, then its image-to-image mode, which takes the base only', () => {
    expect(pickMode(qwenInfo(), 2, true)?.mode.name).toBe('edit');
    expect(pickMode(qwenInfo(), 2, true, { start: true })).toMatchObject({
      mode: { name: 'img2img' },
      used: 1,
    });
    expect(pickMode(qwenInfo(), 2, false, { start: true })?.mode.name).toBe('ref');
    expect(pickMode(withArea(), 1, true, { masked: true, start: true })?.mode.name).toBe('repaint');
  });
});

describe('pickMode with named pictures', () => {
  const guided = () => withGuidedMode(stubInfo());

  it('goes to the mode that takes the picture held, by its name and not its own', () => {
    expect(pickMode(guided(), 0, false, { names: ['control'] })).toMatchObject({
      mode: { name: 'guided' },
      used: 0,
    });
    expect(pickMode(guided(), 0, false)?.mode.name).toBe('pattern');
  });

  it('leaves a mode that requires a picture the draft lacks, and a name no mode takes', () => {
    expect(pickMode(guided(), 2, false)?.mode.name).toBe('remix');
    // a picture of an input the model takes in no mode is not read: the draft still picks, as with no picture
    expect(pickMode(guided(), 0, false, { names: ['depth'] })?.mode.name).toBe('pattern');
  });
});
