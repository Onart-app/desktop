import { describe, expect, it } from 'vitest';

import { StoredGenerationRequestSchema } from '@onart/contracts';

import { frameFixture } from '../../testing/fixtures.ts';
import { qwenInfo, stubInfo, withAreaMode } from '../../testing/fake-models.ts';
import { assetFileUrl } from '../../shared/lib/index.ts';
import { paramsOfFrame, snapshotParams } from './frame-params.ts';

import type { DraftParams } from './frame-params.ts';
import type { FrameId, StoredGenerationRequest } from '@onart/contracts';

const FRAME = 'frm_0000000001' as FrameId;
const REF_FRAME = 'frm_000000000a';
const REF_ASSET = 'ast_000000000b';

/** A request as a turn stores it: what the test cares about is overridden. */
const requestOf = (over: Partial<StoredGenerationRequest> = {}): StoredGenerationRequest =>
  StoredGenerationRequestSchema.parse({
    projectId: 'prj_0000000001',
    threadId: 'thr_0000000001',
    model: 'qwen-image-2.1',
    mode: 't2i',
    prompt: 'a fox in snow',
    profile: 'standard',
    aspect: '16:9',
    ...over,
  });

const apply = (
  request: StoredGenerationRequest,
  frameOver: Record<string, unknown> = {},
  info = qwenInfo(),
) => paramsOfFrame(frameFixture(FRAME, frameOver), request, info, { aspect: '1:1' });

describe('paramsOfFrame', () => {
  it('takes the frame’s model, profile, prompt, numbers and LoRAs, with the seed shown but not fixed', () => {
    const { values, modelFound } = apply(requestOf({ negative: 'blurry' }), {
      seed: 777,
      steps: 30,
      cfg: 2.5,
      sampler: 'heun',
      loras: [{ name: 'ink.safetensors', sha256: 'e'.repeat(64), strength: 0.7 }],
    });
    expect(modelFound).toBe(true);
    expect(values).toMatchObject({
      modelId: 'qwen-image-2.1',
      profileKey: 'standard',
      prompt: 'a fox in snow',
      negative: 'blurry',
      negativeOn: true,
      steps: 30,
      cfg: 2.5,
      sampler: 'heun',
      seed: '777',
      seedFixed: false,
      loras: [{ name: 'ink.safetensors', strength: 0.7 }],
    });
  });

  it('takes the knobs the frame departed on that the model still has, and brings back the graph’s own value where the user’s default moved', () => {
    const knob = (over: Record<string, unknown>) => ({
      name: 'shift',
      kind: 'number' as const,
      default: 3,
      recommended: 3,
      min: 0,
      max: 100,
      step: 0.01,
      track: [0, 10] as [number, number],
      ...over,
    });
    const info = (shift = {}) => ({ ...qwenInfo(), knobs: [knob(shift)] });

    expect(apply(requestOf(), { params: { shift: 6, gone: 1 } }, info()).values.params).toEqual({
      shift: 6,
    });
    // a frame at the graph's own value, on a model the user set to 5: the panel holds the frame's 3
    expect(apply(requestOf(), {}, info({ default: 5 })).values.params).toEqual({ shift: 3 });
    // the same value as the panel's own default is no departure
    expect(
      apply(requestOf(), { params: { shift: 5 } }, info({ default: 5 })).values.params,
    ).toEqual({});
    expect(apply(requestOf()).values.params).toEqual({});
  });

  it('takes the frame’s style into the chip, and clears the chip for a frame made without one', () => {
    expect(apply(requestOf(), { style: 'watercolour' }).values.style).toBe('watercolour');
    expect(apply(requestOf()).values.style).toBe('');
    // with no model only the model-free values are taken, the style among them
    expect(
      paramsOfFrame(frameFixture(FRAME, { style: 'watercolour' }), requestOf(), undefined, {
        aspect: '1:1',
      }).values.style,
    ).toBe('watercolour');
  });

  it('keeps the references in order, a frame and an imported file each, and the base of an edit', () => {
    const { values } = apply(requestOf({ mode: 'edit', refs: [REF_FRAME, REF_ASSET] as never }));
    expect(values.refs?.map(({ kind, id }) => [kind, id])).toEqual([
      ['frame', REF_FRAME],
      ['asset', REF_ASSET],
    ]);
    expect(values.base).toBe(true);
    expect(values.baseApplied).toBe(true);
  });

  it('brings an imported file back as a reference with its picture, the main one and a named input alike', () => {
    const { values } = apply(
      requestOf({
        mode: 'edit',
        refs: [REF_ASSET] as never,
        images: { control: [REF_ASSET] } as never,
      }),
    );
    // a frame's reference that came from another project, or was uploaded, is stored as an asset: a chip with no picture reads as a lost reference
    expect(values.refs?.map(({ thumb }) => thumb)).toEqual([assetFileUrl(REF_ASSET)]);
    expect(values.images?.control?.map(({ thumb }) => thumb)).toEqual([assetFileUrl(REF_ASSET)]);
  });

  it('brings back every named picture of a frame, as the references, a name the model no longer takes too', () => {
    const request = requestOf({
      model: 'stub',
      mode: 'guided',
      images: { control: [REF_FRAME], depth: [REF_ASSET] } as never,
    });

    const { values } = apply(request, { model: 'stub' }, stubInfo());

    expect(
      Object.entries(values.images ?? {}).map(([name, list]) => [name, list.map(({ id }) => id)]),
    ).toEqual([
      ['control', [REF_FRAME]],
      ['depth', [REF_ASSET]],
    ]);
  });

  it('takes a ratio as the tile, at the «Розмір» the request chose', () => {
    const { values } = apply(requestOf({ aspect: '4:3', size: 512 }));
    expect(values).toMatchObject({ aspect: '4:3', size: null, sizeBase: 512, sizeLocked: true });
  });

  it('takes an exact size as it was asked for', () => {
    const { values } = apply(requestOf({ aspect: { width: 800, height: 480 } }));
    expect(values.size).toEqual({ width: 800, height: 480 });
    expect(values.sizeBase).toBeNull();
  });

  it('takes the frame’s exact size, its tile when whole pixels give it one, else its own ratio', () => {
    const wide = apply(requestOf({ aspect: { width: 1920, height: 1080 } })).values;
    expect(wide).toMatchObject({
      aspect: '16:9',
      size: { width: 1920, height: 1080 },
      sizeRatio: null,
    });
    // a frame of the 32 grid era is no tile now: it keeps its own proportion
    const old = apply(requestOf({ aspect: { width: 1376, height: 768 } })).values;
    expect(old).toMatchObject({ size: { width: 1376, height: 768 }, sizeRatio: 1376 / 768 });
  });

  it('takes the prompt, the references and the seed when the model is gone, and says so', () => {
    const { values, modelFound } = paramsOfFrame(
      frameFixture(FRAME, { model: 'removed' }),
      requestOf({ model: 'removed', refs: [REF_FRAME] as never }),
      undefined,
      { aspect: '1:1' },
    );
    expect(modelFound).toBe(false);
    expect(Object.keys(values).sort()).toEqual([
      'base',
      'baseApplied',
      'boxes',
      'images',
      'mask',
      'prompt',
      'refs',
      'seed',
      'seedFixed',
      'startImage',
      'strength',
      'style',
    ]);
  });
});

describe('an inpainted frame', () => {
  const masked = requestOf({
    mode: 'repaint',
    init: REF_FRAME as never,
    mask: 'ast_000000000c' as never,
    refs: [REF_ASSET],
  });

  it('brings back its base first, then the references, and the area at the base’s size', () => {
    const { values } = apply(masked, { width: 1024, height: 1536 });
    expect(values.refs?.map((one) => one.id)).toEqual([REF_FRAME, REF_ASSET]);
    expect(values).toMatchObject({
      base: true,
      baseApplied: true,
      mask: { id: 'ast_000000000c', width: 1024, height: 1536 },
    });
  });

  it('clears the area of a draft that had one when the frame had none', () => {
    expect(apply(requestOf({ mode: 'edit', refs: [REF_FRAME as never] })).values.mask).toBeNull();
  });
});

describe('a detail pass', () => {
  // its mask only carries the detail areas, in a mode that takes no mask: it is no painted area
  const detailed = requestOf({
    mode: 'img2img',
    init: REF_FRAME as never,
    mask: 'ast_000000000c' as never,
  });

  it('brings its source back as the start image and never its mask as an area', () => {
    const { values } = apply(detailed, { width: 1024, height: 1536 });
    expect(values.mask).toBeNull();
    expect(values.refs?.map((one) => one.id)).toEqual([REF_FRAME]);
    expect(values).toMatchObject({ base: true, startImage: true });
  });

  it('brings the mask as the area when the frame’s mode takes one', () => {
    const { values } = apply({ ...detailed, mode: 'repaint' }, {}, withAreaMode(qwenInfo()));
    expect(values.mask).toMatchObject({ id: 'ast_000000000c' });
  });
});

describe('an edit with layout boxes', () => {
  const BOX = { x: 0.1, y: 0.2, w: 0.4, h: 0.3, kind: 'text' as const, words: 'ORBIT' };
  const boxed = requestOf({ mode: 'edit', refs: [REF_FRAME], boxes: [BOX] });

  it('brings its boxes back with the base, and a frame with none empties the draft’s', () => {
    expect(apply(boxed).values).toMatchObject({ base: true, boxes: [BOX] });
    expect(apply(requestOf({ mode: 'edit', refs: [REF_FRAME as never] })).values.boxes).toEqual([]);
  });
});

describe('a frame that grew from a source picture', () => {
  const refined = requestOf({ mode: 'img2img', init: REF_FRAME as never, strength: 0.4 });

  it('brings the source back as the base, with its strength, so the next press refines again', () => {
    const { values } = apply(refined);
    expect(values.refs?.map((one) => one.id)).toEqual([REF_FRAME]);
    expect(values).toMatchObject({
      base: true,
      baseApplied: true,
      startImage: true,
      strength: 0.4,
      mask: null,
    });
  });

  it('keeps the mode’s own strength when the frame asked none, and leaves the source out of a model with no start image', () => {
    expect(
      apply(requestOf({ mode: 'img2img', init: REF_FRAME as never })).values.strength,
    ).toBeNull();
    const textOnly = {
      ...qwenInfo(),
      modes: qwenInfo().modes.filter((mode) => !mode.inputs.init),
    };
    expect(apply(refined, {}, textOnly).values).toMatchObject({
      refs: [],
      base: false,
      startImage: false,
    });
  });
});

describe('snapshotParams', () => {
  it('copies the named values, so a later change of the draft does not reach the snapshot', () => {
    const draft = {
      prompt: 'old',
      loras: [{ name: 'a', strength: 1 }],
      size: { width: 64, height: 64 },
    } as DraftParams;
    const before = snapshotParams(draft, ['prompt', 'loras', 'size']);
    const [lora] = draft.loras;
    if (lora) {
      lora.strength = 2;
    }
    draft.size = { width: 1, height: 1 };
    expect(before).toEqual({
      prompt: 'old',
      loras: [{ name: 'a', strength: 1 }],
      size: { width: 64, height: 64 },
    });
  });
});
