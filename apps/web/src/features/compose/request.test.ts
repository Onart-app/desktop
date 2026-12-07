import { GenerationRequestSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  builtEntryInfo,
  qwenInfo,
  stubInfo,
  withAreaMode,
  withBoxesMode,
  withStyleMode,
  withoutLimits,
} from '../../testing/fake-models.ts';
import { profileChoices } from './profiles.ts';
import { buildRequest } from './request.ts';

import type { DraftSnapshot } from './request.ts';
import type { ModelInfo } from '@onart/contracts';

const PROJECT = 'prj_0000000001' as const;
const THREAD = 'thr_0000000001' as const;
const FRAME = 'frm_000000000a' as const;

const draft = (over: Partial<DraftSnapshot> = {}): DraftSnapshot => ({
  prompt: 'yellow ice cream',
  negative: '',
  negativeOn: false,
  style: '',
  transparent: false,
  refs: [],
  base: false,
  baseApplied: false,
  loras: [],
  aspect: '1:1',
  count: 3,
  steps: 25,
  cfg: 1,
  sampler: 'euler',
  scheduler: 'simple',
  seed: '',
  seedFixed: false,
  ...over,
});

/** Qwen with a mode that repaints an area (an init image and a mask). */
const withRepaint = (): ModelInfo => withAreaMode(qwenInfo());

const build = (
  over: Partial<DraftSnapshot> = {},
  info: ModelInfo = qwenInfo(),
  key = 'standard',
) => {
  const choice = profileChoices(info, []).find((entry) => entry.key === key);
  if (choice === undefined) {
    throw new Error('no profile');
  }
  const request = buildRequest(draft(over), { info, choice, projectId: PROJECT, threadId: THREAD });
  if (request !== null) {
    GenerationRequestSchema.parse(request);
  }
  return request;
};

describe('buildRequest with layout boxes', () => {
  const BOXES = [
    { x: 0.1, y: 0.1, w: 0.5, h: 0.2, kind: 'text' as const, words: 'ORBIT' },
    {
      x: 0.2,
      y: 0.5,
      w: 0.3,
      h: 0.3,
      kind: 'object' as const,
      words: 'a radio',
      colour: '#e5533d',
    },
  ];

  it('sends them with the edit of a mode that takes boxes, at most as many as it takes', () => {
    const request = build(
      { refs: [FRAME], base: true, boxes: BOXES },
      withBoxesMode(qwenInfo(), 1),
    );
    expect(request).toMatchObject({ mode: 'edit', boxes: [BOXES[0]] });
  });

  it('leaves them out where the picked mode takes none, and a request with none keeps its shape', () => {
    expect(build({ refs: [FRAME], base: true, boxes: BOXES })).not.toHaveProperty('boxes');
    expect(
      build({ refs: [FRAME], base: true, boxes: [] }, withBoxesMode(qwenInfo())),
    ).not.toHaveProperty('boxes');
  });
});

describe('buildRequest with a painted area', () => {
  const MASK = { id: 'ast_0000000001' as const, width: 1024, height: 1024 };
  const area = (over: Partial<DraftSnapshot> = {}) =>
    build({ refs: [FRAME], base: true, mask: MASK, ...over }, withRepaint());

  it('sends the base as init with the mask, the other references after it, one version of the base’s card whatever the count, and no shape', () => {
    const request = area({
      refs: [FRAME, 'frm_000000000b', 'ast_0000000002'],
      aspect: '16:9',
      sizeBase: 512,
    });
    expect(request).toMatchObject({
      mode: 'repaint',
      init: FRAME,
      mask: MASK.id,
      refs: ['frm_000000000b', 'ast_0000000002'],
      asVersion: true,
      seeds: { count: 1 },
    });
    expect(request).not.toHaveProperty('aspect');
    expect(request).not.toHaveProperty('size');
  });

  it('sends no refs when the base is alone, and a card of its own when the base came from applied parameters', () => {
    expect(area()).not.toHaveProperty('refs');
    expect(area({ baseApplied: true })).not.toHaveProperty('asVersion');
  });

  it('sends the detail pass of a mask that holds detail areas with the mask, its strength only where it left the default, and none for a mask of edit areas alone', () => {
    const detailed = (strength: number) => ({ ...MASK, detail: { areas: 2, strength } });
    expect(area({ mask: detailed(0.4) })).toMatchObject({ mask: MASK.id, detail: {} });
    expect(area({ mask: detailed(0.6) })).toMatchObject({ detail: { strength: 0.6 } });
    expect(area()).not.toHaveProperty('detail');
    // a model with no mode for the area takes no mask, so no detail pass goes either
    expect(build({ refs: [FRAME], base: true, mask: detailed(0.6) })).not.toHaveProperty('detail');
  });

  it('sends the remove pass of a mask that holds remove areas, never with a text, and asks no prompt for remove or fix areas', () => {
    const removing = { ...MASK, remove: { areas: 1 }, editless: true as const };
    const request = area({ mask: removing, prompt: '' });
    expect(request).toMatchObject({ mask: MASK.id, remove: {}, prompt: '' });
    expect(request).not.toHaveProperty('remove.prompt');
    expect(area({ mask: { ...MASK, remove: { areas: 1 } }, prompt: '' })).toMatchObject({
      remove: {},
    });
    // fix areas alone run the fix default: no prompt asked, and no remove pass
    expect(area({ prompt: '' })).not.toHaveProperty('remove');
    expect(area({ prompt: '' })).not.toBeNull();
    // detail areas alone are a pass of their own: a prompt is still asked
    const detailOnly = { ...MASK, detail: { areas: 1, strength: 0.4 }, editless: true as const };
    expect(area({ mask: detailOnly, prompt: '' })).toBeNull();
    // a model with no mode for the area takes no mask, so no remove pass goes either
    expect(build({ refs: [FRAME], base: true, mask: removing })).not.toHaveProperty('remove');
  });

  it('sends a plain edit of the base to a model with no mode for the area', () => {
    const request = build({ refs: [FRAME], base: true, mask: MASK });
    expect(request).toMatchObject({ mode: 'edit', refs: [FRAME] });
    expect(request).not.toHaveProperty('mask');
    expect(request).not.toHaveProperty('init');
  });
});

describe('buildRequest', () => {
  it('sends transparent only when it is on and the model supports it', () => {
    expect(build({ transparent: true })?.transparent).toBe(true);
    expect(build({ transparent: false })).not.toHaveProperty('transparent');
    expect(build({ transparent: true }, stubInfo())).not.toHaveProperty('transparent');
  });

  it('is null without a prompt', () => {
    expect(build({ prompt: '   ' })).toBeNull();
  });

  it('sends the plain panel as the studio defaults would run it', () => {
    expect(build()).toEqual({
      projectId: PROJECT,
      threadId: THREAD,
      author: 'user',
      model: 'qwen-image-2.1',
      mode: 't2i',
      prompt: 'yellow ice cream',
      profile: 'standard',
      aspect: '1:1',
      seeds: { count: 3 },
    });
  });

  it("compares cfg with the profile's value for the negative prompt when one is sent", () => {
    const request = build({ negativeOn: true, negative: ' blurry ', cfg: 2.5 });
    expect(request?.negative).toBe('blurry');
    expect(request?.advanced).toBeUndefined();
    // an open negative without text says «none» (a built-in one must not come back), and cfg 2.5 is a change from the plain 1
    const empty = build({ negativeOn: true, negative: '', cfg: 2.5 });
    expect(empty?.negative).toBe('');
    expect(empty?.advanced).toEqual({ cfg: 2.5 });
    // a closed one sends nothing: the model's own applies
    expect(build({ negativeOn: false, negative: '' })?.negative).toBeUndefined();
  });

  it('drops the negative of a model without one', () => {
    const info = { ...qwenInfo(), supports: { ...qwenInfo().supports, negative: false } };
    expect(build({ negativeOn: true, negative: 'x' }, info)?.negative).toBeUndefined();
  });

  it('fixes the seed: one frame is [seed], several are a range', () => {
    expect(build({ seedFixed: true, seed: '42', count: 1 })?.seeds).toEqual([42]);
    expect(build({ seedFixed: true, seed: '42', count: 4 })?.seeds).toEqual({ from: 42, to: 45 });
    expect(build({ seedFixed: false, seed: '42', count: 4 })?.seeds).toEqual({ count: 4 });
    expect(build({ seedFixed: true, seed: '', count: 2 })?.seeds).toEqual({ count: 2 });
  });

  it('asks one seed in an edit, whatever the count', () => {
    expect(build({ refs: [FRAME], base: true, count: 3 })?.seeds).toEqual({ count: 1 });
    expect(
      build({ refs: [FRAME], base: true, count: 3, seedFixed: true, seed: '42' })?.seeds,
    ).toEqual([42]);
  });

  it('picks the mode from the references and sends only the ones it uses', () => {
    const edit = build({ refs: [FRAME], base: true });
    expect(edit).toMatchObject({ mode: 'edit', refs: [FRAME] });
    expect(build({ refs: [FRAME], base: false })?.mode).toBe('ref');
    const stub = build(
      { refs: [FRAME, 'frm_000000000b', 'frm_000000000c', 'frm_000000000d'] },
      stubInfo(),
    );
    expect(stub?.mode).toBe('remix');
    expect(stub?.refs).toHaveLength(3);
  });

  it('makes an edit from the first reference a version of it, unless the base came from «Застосувати параметри»', () => {
    expect(build({ refs: [FRAME], base: true })).toMatchObject({ mode: 'edit', asVersion: true });
    expect(build({ refs: [FRAME], base: true, baseApplied: true })).not.toHaveProperty('asVersion');
    expect(build({ refs: [FRAME], base: false })).not.toHaveProperty('asVersion');
    // an imported file is no frame of the gallery: nothing to be a version of
    expect(build({ refs: ['ast_000000000c'], base: true })).not.toHaveProperty('asVersion');
    expect(build({ base: true })).not.toHaveProperty('asVersion');
  });

  it('makes a version of the base in any mode that edits from one, whatever its name', () => {
    const remix = build({ refs: [FRAME], base: true }, stubInfo());
    expect(remix).toMatchObject({ mode: 'remix', asVersion: true });
    const named = (modeName: string): ModelInfo => {
      const info = qwenInfo();
      return {
        ...info,
        modes: info.modes.map((one) => ({
          ...one,
          name: one.name === 'edit' ? modeName : one.name,
        })),
      };
    };
    expect(build({ refs: [FRAME], base: true }, named('rework'))).toMatchObject({
      mode: 'rework',
      asVersion: true,
    });
    expect(build({ refs: [FRAME], base: false }, named('rework'))?.mode).toBe('ref');
  });

  it('sends no asVersion when no mode edits from a base: a plain reference generation', () => {
    const info = stubInfo();
    const plain: ModelInfo = {
      ...info,
      modes: info.modes.map((one) =>
        one.name === 'remix'
          ? { ...one, inputs: { refs: one.inputs.refs, init: false, mask: false } }
          : one,
      ),
    };
    const sent = build({ refs: [FRAME], base: true }, plain);
    expect(sent?.mode).toBe('remix');
    expect(sent).not.toHaveProperty('asVersion');
  });

  it('sends LoRAs only to a model that takes them', () => {
    const loras = [{ name: 'brand.safetensors', strength: 0.75 }];
    expect(build({ loras })).toMatchObject({ loras });
    expect(build({ loras }, stubInfo())?.loras).toEqual(loras);
    const noLoras = { ...stubInfo(), supports: { ...stubInfo().supports, loras: false } };
    expect(build({ loras }, noLoras)?.loras).toBeUndefined();
  });

  it('sends the ratio while the size is the profile own, the explicit size once it is set', () => {
    expect(build({ aspect: '16:9' })?.aspect).toBe('16:9');
    expect(build({ aspect: '16:9', size: null })?.aspect).toBe('16:9');
    expect(build({ aspect: '16:9', size: { width: 1280, height: 736 } })?.aspect).toEqual({
      width: 1280,
      height: 736,
    });
  });

  it('sends the chosen «Розмір» as `size` beside the ratio, in every mode', () => {
    expect(build({ aspect: '16:9', sizeBase: 1536 })).toMatchObject({ aspect: '16:9', size: 1536 });
    expect(build({ aspect: '16:9' })).not.toHaveProperty('size');
  });

  it("leaves the aspect out of an edit while no shape is chosen, whose proportion is the ref's, and keeps it for a reference mode", () => {
    const size = { width: 640, height: 640 };
    const edit = build({ refs: [FRAME], base: true, aspect: '16:9', sizeBase: 1536 });
    expect(edit).toMatchObject({ mode: 'edit', size: 1536 });
    expect(edit).not.toHaveProperty('aspect');
    expect(build({ refs: [FRAME], base: true })).not.toHaveProperty('aspect');
    expect(build({ refs: [FRAME], base: false, size })).toMatchObject({
      mode: 'ref',
      aspect: size,
    });
  });

  it('carries the ratio or the explicit size of an edit once a shape is chosen, with «Розмір» as its area', () => {
    const tile = build({ refs: [FRAME], base: true, shaped: true, aspect: '16:9', sizeBase: 1536 });
    expect(tile).toMatchObject({ mode: 'edit', aspect: '16:9', size: 1536 });
    const size = { width: 640, height: 384 };
    const moved = build({ refs: [FRAME], base: true, shaped: true, size });
    expect(moved).toMatchObject({ mode: 'edit', aspect: size });
    expect(moved).not.toHaveProperty('size');
  });

  it('sends a free size to the stub model as well, and none to a model without limits', () => {
    const size = { width: 400, height: 240 };
    expect(build({ size }, stubInfo())?.aspect).toEqual(size);
    expect(build({ size }, withoutLimits(stubInfo()))?.aspect).toBe('1:1');
  });

  it('sends the style chip apart from the prompt, trimmed, and nothing when it is blank', () => {
    const styled = build({ style: '  watercolour, soft edges  ' });
    expect(styled).toMatchObject({ prompt: 'yellow ice cream', style: 'watercolour, soft edges' });
    expect(GenerationRequestSchema.safeParse(styled).success).toBe(true);
    expect(build({ style: '   ' })).not.toHaveProperty('style');
    expect(build()).not.toHaveProperty('style');
  });

  it('names the built-in profile a saved profile is based on', () => {
    const info = qwenInfo();
    const saved = {
      id: 'prf_0000000001' as const,
      model: info.id,
      name: 'Банер',
      values: { steps: 30, cfg: 1, cfgWithNegative: 3, longSide: 2048 },
      createdAt: '2026-10-17T10:00:00.000Z' as const,
    };
    const choice = profileChoices(info, [saved]).find((entry) => entry.own);
    expect(choice?.base.name).toBe('detail');
    if (choice !== undefined) {
      const request = buildRequest(draft({ steps: 30 }), {
        info,
        choice,
        projectId: PROJECT,
        threadId: THREAD,
      });
      // detail's own steps are 36, so 30 is sent as an override
      expect(request).toMatchObject({ profile: 'detail', advanced: { steps: 30 } });
    }
  });
});

describe('buildRequest with a start image', () => {
  const start = (over: Partial<DraftSnapshot> = {}, info: ModelInfo = builtEntryInfo()) =>
    build({ refs: [FRAME], ...over }, info);

  it('sends the picture of a built entry as init, never as a reference, a version of its card, and no shape until one is chosen', () => {
    const request = start({ aspect: '16:9' });
    expect(request).toMatchObject({ mode: 'img2img', init: FRAME, asVersion: true });
    expect(request).not.toHaveProperty('refs');
    expect(request).not.toHaveProperty('aspect');
  });

  it('sends the mask of its area with the picture, in the area mode', () => {
    const mask = { id: 'ast_0000000001' as const, width: 64, height: 64 };
    expect(start({ base: true, mask })).toMatchObject({
      mode: 'inpaint',
      init: FRAME,
      mask: mask.id,
    });
  });

  it('sends «Сила зміни» only when it departs from the mode’s own', () => {
    expect(start({ strength: 0.3 })).toMatchObject({ strength: 0.3 });
    expect(start({ strength: 0.65 })).not.toHaveProperty('strength');
    expect(start({ strength: null })).not.toHaveProperty('strength');
    expect(start({ strength: 0.3 }, qwenInfo())).not.toHaveProperty('strength');
  });

  it('starts Qwen from its base only once the base is made the start image', () => {
    expect(start({ base: true }, qwenInfo())).toMatchObject({ mode: 'edit', refs: [FRAME] });
    const request = start({ base: true, startImage: true, strength: 0.4 }, qwenInfo());
    expect(request).toMatchObject({ mode: 'img2img', init: FRAME, strength: 0.4 });
    expect(request).not.toHaveProperty('refs');
  });
});

describe('buildRequest on a mode that declares its shape', () => {
  const style = (over: Partial<DraftSnapshot> = {}) =>
    build(
      {
        prompt: '',
        images: { style: [FRAME] },
        loras: [{ name: 'a.safetensors', strength: 0.8 }],
        params: { shift: 5, grain: 0.5 },
        ...over,
      },
      withStyleMode(qwenInfo()),
    );

  it('goes with an empty prompt where the mode makes it optional, and not elsewhere', () => {
    expect(style()).toMatchObject({ mode: 'restyle', prompt: '' });
    expect(build({ prompt: '' })).toBeNull();
  });

  it('sends only the knobs the mode has and no LoRA, keeping both in the draft for a mode that takes them', () => {
    const request = style();
    expect(request?.advanced?.params).toEqual({ shift: 5 });
    expect(request).not.toHaveProperty('loras');
    const other = build(
      { loras: [{ name: 'a.safetensors', strength: 0.8 }], params: { shift: 5, grain: 0.5 } },
      withStyleMode(qwenInfo()),
    );
    expect(other).toMatchObject({ mode: 't2i', loras: [{ name: 'a.safetensors' }] });
    expect(other?.advanced?.params).toEqual({ shift: 5, grain: 0.5 });
  });
});
