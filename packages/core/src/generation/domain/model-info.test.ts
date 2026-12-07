import { ASPECT_PRESETS, ManifestSchema, ModelInfoSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { FAKE_SOURCES, makeFakeAdapter, makeFakeRemoteAdapter } from '../testing/index.ts';
import { describeModel, markDefaultModel } from './model-info.ts';

import type { Manifest } from '@onart/contracts';

/** A Qwen-like model: negative needs cfg > 1, a firstRef edit, samplers, a range of its own. */
const withOptions = (): Manifest => {
  const { manifest } = makeFakeAdapter();
  return ManifestSchema.parse({
    ...manifest,
    advanced: {
      steps: [1, 40],
      cfg: [1, 8, 0.25],
      sampler: ['dpmpp_2m', 'euler', 'heun'],
      scheduler: ['karras', 'simple'],
    },
  });
};

/** A model with nothing in common: its own modes, a mask, no negative rules, no ranges. */
const bare = (): Manifest =>
  ManifestSchema.parse({
    id: 'bare',
    version: '1.0.0',
    label: 'Bare model',
    engine: 'bare',
    license: { name: 'test', commercial: 'yes' },
    modes: {
      pattern: {},
      inpaint: { label: 'Inpaint', init: true, mask: true },
      mix: { label: 'Mix', refs: { min: 2, max: 4 } },
    },
    features: { negative: false, transparent: false, seed: true },
    defaults: { steps: 8, cfg: 3 },
    profiles: {
      sketch: { longSide: 256, steps: 4 },
      standard: { longSide: 512 },
      detail: { longSide: 1024, steps: 16, cfg: 4, label: 'Final' },
      turbo: { longSide: 512, steps: 2, cfg: 1 },
    },
    aspects: ['21:9', '1:1'],
  });

describe('describeModel', () => {
  it('names the model and lists every mode with the inputs it takes', () => {
    const info = describeModel(withOptions());

    expect(info).toMatchObject({ id: 'fake-model', name: 'Fake model', engine: 'fake' });
    expect(info.modes).toEqual([
      { name: 't2i', label: 'Text to image', inputs: { refs: null, init: false, mask: false } },
      {
        name: 'edit',
        label: 'Edit',
        boxes: 3,
        inputs: { refs: { min: 1, max: 2 }, init: false, mask: false, size: 'firstRef', grid: 32 },
      },
      {
        name: 'img2img',
        label: 'Image to image',
        inputs: { refs: null, init: true, mask: false, strength: 0.5 },
      },
      {
        name: 'inpaint',
        label: 'Edit an area',
        inputs: { refs: { min: 0, max: 2 }, init: true, mask: true, size: 'init' },
      },
    ]);
  });

  it('falls back to the mode name for a label and reports a mask and refs as declared', () => {
    expect(describeModel(bare()).modes).toEqual([
      { name: 'pattern', label: 'pattern', inputs: { refs: null, init: false, mask: false } },
      { name: 'inpaint', label: 'Inpaint', inputs: { refs: null, init: true, mask: true } },
      { name: 'mix', label: 'Mix', inputs: { refs: { min: 2, max: 4 }, init: false, mask: false } },
    ]);
  });

  it('carries the shape a mode declares: an optional prompt, its own knobs, no LoRAs', () => {
    const manifest = ManifestSchema.parse({
      ...bare(),
      knobs: { shift: { kind: 'number', default: 3, min: 0, max: 10, step: 0.5, track: [0, 10] } },
      modes: { pattern: {}, style: { prompt: 'optional', knobs: ['shift'], loras: false } },
    });
    const [plain, styled] = describeModel(manifest).modes;
    expect(plain).not.toHaveProperty('prompt');
    expect(plain).not.toHaveProperty('knobs');
    expect(plain).not.toHaveProperty('loras');
    expect(styled).toMatchObject({ prompt: 'optional', knobs: ['shift'], loras: false });
  });

  it('resolves every profile value and marks standard as the default', () => {
    expect(describeModel(withOptions()).profiles).toEqual([
      { name: 'sketch', label: 'sketch', longSide: 256, steps: 5, cfg: 1, cfgWithNegative: 2 },
      {
        name: 'standard',
        label: 'standard',
        longSide: 512,
        steps: 10,
        cfg: 1,
        cfgWithNegative: 2,
        default: true,
      },
      { name: 'detail', label: 'detail', longSide: 1024, steps: 20, cfg: 1, cfgWithNegative: 2 },
    ]);
  });

  it('keeps the profile cfg for the negative when the model needs no raise, extras last', () => {
    const profiles = describeModel(bare()).profiles;

    expect(profiles.map((profile) => profile.name)).toEqual([
      'sketch',
      'standard',
      'detail',
      'turbo',
    ]);
    expect(profiles[1]).toMatchObject({ steps: 8, cfg: 3, cfgWithNegative: 3, default: true });
    expect(profiles[2]).toMatchObject({ label: 'Final', cfg: 4, cfgWithNegative: 4 });
    expect(profiles[3]).toMatchObject({ cfg: 1, cfgWithNegative: 1 });
    expect(profiles.filter((profile) => profile.default)).toHaveLength(1);
  });

  it('raises a cfg of 1 to cfgWithNegative only on a model whose negative needs cfg > 1', () => {
    const manifest = ManifestSchema.parse({
      ...withOptions(),
      profiles: {
        sketch: { longSide: 256 },
        standard: { longSide: 512, cfg: 4 },
        detail: { longSide: 1024 },
      },
    });

    const [sketch, standard] = describeModel(manifest).profiles;
    expect(sketch).toMatchObject({ cfg: 1, cfgWithNegative: 2 });
    expect(standard).toMatchObject({ cfg: 4, cfgWithNegative: 4 });
  });

  it('offers the presets and the model own ratios once each, from the widest to the tallest', () => {
    expect(describeModel(withOptions()).aspects).toEqual([...ASPECT_PRESETS]);
    expect(describeModel(bare()).aspects).toEqual(['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
    expect(describeModel({ ...bare(), aspects: ['2:3', '3:2', '16:9'] }).aspects).toEqual([
      '16:9',
      '3:2',
      '4:3',
      '1:1',
      '3:4',
      '2:3',
      '9:16',
    ]);
  });

  it('takes the ranges and options from advanced, the default first', () => {
    const info = describeModel(withOptions());

    expect(info.steps).toEqual({ min: 1, max: 40 });
    expect(info.cfg).toEqual({ min: 1, max: 8, step: 0.25 });
    expect(info.samplers).toEqual(['euler', 'dpmpp_2m', 'heun']);
    expect(info.schedulers).toEqual(['simple', 'karras']);
  });

  it('lets a declared cfg track reach the profiles’ own values, and keeps a fixed one as declared', () => {
    const raised = (cfg: [number, number, number]) =>
      ManifestSchema.parse({
        ...withOptions(),
        defaults: { ...withOptions().defaults, cfg: 7 },
        advanced: { ...withOptions().advanced, cfg },
      });
    expect(describeModel(raised([0, 6, 0.1])).cfg).toEqual({ min: 0, max: 7, step: 0.1 });
    expect(describeModel(raised([1, 1, 0.1])).cfg).toMatchObject({ min: 1, max: 1 });
  });

  it('spans the profiles when the manifest declares no range and offers no sampler', () => {
    const info = describeModel(bare());

    expect(info.steps).toEqual({ min: 2, max: 16 });
    expect(info.cfg).toEqual({ min: 1, max: 4, step: 0.5 });
    expect(info.samplers).toEqual([]);
    expect(info.schedulers).toEqual([]);
  });

  it('copies the manifest side limits without the engine grid, and leaves them out when there are none', () => {
    expect(describeModel(withOptions()).limits).toEqual({
      minSide: 64,
      maxSide: 1024,
    });
    expect(describeModel(bare())).not.toHaveProperty('limits');
  });

  it('reports what the model supports from its manifest', () => {
    expect(describeModel(withOptions()).supports).toEqual({
      loras: false,
      negative: true,
      transparent: true,
    });
    expect(describeModel(bare()).supports).toEqual({
      loras: false,
      negative: false,
      transparent: false,
    });
    const loras = makeFakeAdapter({
      max: 1,
      strength: { min: 0, max: 1, step: 0.1, default: 1 },
      match: { keys: ['^x'], blocks: 1 },
    }).manifest;
    expect(describeModel(loras).supports.loras).toBe(true);
  });

  it('reports the LoRA hub for every model that takes LoRAs, with a base or without', () => {
    const loras = {
      max: 1,
      strength: { min: 0, max: 1, step: 0.1, default: 1 },
      match: { keys: ['^x'], blocks: 1 },
    };
    expect(describeModel(makeFakeAdapter(loras).manifest).supports.loraHub).toBe(true);
    expect(describeModel(withOptions()).supports).not.toHaveProperty('loraHub');
    const hub = describeModel(
      makeFakeAdapter({ ...loras, hub: { baseModels: ['test/stub-base'] } }).manifest,
    );
    expect(hub.supports.loraHub).toBe(true);
    expect(ModelInfoSchema.safeParse(hub).success).toBe(true);
  });

  it('reports the processor text encoder when some encoder variant has `cpu`', () => {
    expect(describeModel(withOptions()).supports).not.toHaveProperty('cpuTextEncoder');
    const quantized = makeFakeAdapter(undefined, FAKE_SOURCES).manifest;
    const info = describeModel(quantized);
    expect(info.supports.cpuTextEncoder).toBe(true);
    expect(ModelInfoSchema.safeParse(info).success).toBe(true);

    const encoder = FAKE_SOURCES.textEncoder;
    const noCpu = makeFakeAdapter(undefined, {
      ...FAKE_SOURCES,
      ...(encoder === undefined
        ? {}
        : {
            textEncoder: {
              ...encoder,
              variants: encoder.variants.filter((variant) => variant.cpu !== true),
            },
          }),
    }).manifest;
    expect(describeModel(noCpu).supports).not.toHaveProperty('cpuTextEncoder');
  });

  it('gives an answer the contract schema accepts, for each shape', () => {
    for (const manifest of [withOptions(), bare()]) {
      expect(ModelInfoSchema.safeParse(describeModel(manifest)).success).toBe(true);
    }
  });
});

describe('the default model beside a remote one', () => {
  const local = describeModel(makeFakeAdapter().manifest);
  const remote = describeModel(makeFakeRemoteAdapter().manifest);

  it('says a remote model is remote, and never makes it the default while a local one is listed, whatever the user drew last', () => {
    expect(remote.remote).toEqual({ provider: 'fal', type: 'fal' });
    expect(local).not.toHaveProperty('remote');
    for (const latest of [undefined, remote.id]) {
      const marked = markDefaultModel([remote, local], latest);
      expect(marked.find((model) => model.default === true)?.id).toBe(local.id);
    }
    expect(markDefaultModel([remote], remote.id)[0]?.default).toBe(true);
  });
});
