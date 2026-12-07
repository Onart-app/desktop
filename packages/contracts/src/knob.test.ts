import { describe, expect, it } from 'vitest';

import { knobDepartures, knobRefusal, knobsTaken, knobTrack, spliceKnob } from './knob.ts';
import { qwenImage21Manifest } from './fixtures/qwen-image-2-1.ts';
import { ManifestSchema } from './manifest.ts';
import { applyModelParams, modelParamIssues, recommendedParams } from './model-params.ts';
import { GenerationRequestSchema } from './request.ts';
import { validateRequest } from './request-check.ts';

import type { ManifestKnobs } from './knob.ts';

const knobs: ManifestKnobs = {
  shift: { kind: 'number', default: 3, min: 0, max: 100, step: 0.01, track: [0, 10] },
  steps_per: { kind: 'number', int: true, default: 2, min: 1, max: 8, step: 1, track: [1, 8] },
  swap: { kind: 'switch', default: false },
  style: { kind: 'choice', default: 'regular', options: ['regular', 'nested'] },
};
const manifest = { ...ManifestSchema.parse(qwenImage21Manifest), knobs };

const issues = (params: Record<string, number | boolean | string>) =>
  validateRequest(
    GenerationRequestSchema.parse({
      projectId: 'prj_0123456789',
      threadId: 'thr_abcdefghjk',
      model: 'qwen-image-2.1',
      mode: 't2i',
      prompt: 'a coin',
      advanced: { params },
    }),
    manifest,
  );

describe('knobTrack', () => {
  it('slides a long bound to what reads well and lets a typed value go to the bound', () => {
    expect(knobTrack({ min: 0, max: 100 }, 4)).toEqual([0, 10]);
    expect(knobTrack({ min: 0, max: 100 }, 30)).toEqual([0, 60]);
    expect(knobTrack({ min: 0, max: 8 }, 2)).toEqual([0, 8]);
    expect(knobTrack({ min: -100, max: 100 }, 1)).toEqual([-10, 10]);
  });
});

describe('knobRefusal', () => {
  it.each([
    ['shift', 5, undefined],
    ['shift', 101, 'range'],
    ['shift', 'big', 'type'],
    ['steps_per', 2.5, 'type'],
    ['swap', 'yes', 'type'],
    ['style', 'nested', undefined],
    ['style', 'other', 'option'],
  ] as const)('%s = %j is %s', (name, value, refusal) => {
    const knob = knobs[name];
    expect(knob && knobRefusal(knob, value)).toBe(refusal);
  });
});

describe('a request’s knobs', () => {
  it('are accepted inside what the knob takes', () => {
    expect(issues({ shift: 5, swap: true, style: 'nested', steps_per: 4 })).toEqual([]);
  });

  it('are no issue when the model does not take them: a stored request runs without them, with a warning', () => {
    expect(issues({ nope: 1, style: 'other', shift: 200, swap: 1 })).toEqual([]);
  });
});

describe('knobDepartures and knobsTaken', () => {
  it('keep only what departs from the knob’s own value, and drop a name or value the model does not take', () => {
    expect(knobDepartures(knobs, { shift: 3, swap: true, other: 1 })).toEqual({ swap: true });
    expect(knobDepartures(knobs, { shift: 3 })).toBeUndefined();
    expect(knobDepartures(undefined, { shift: 4 })).toBeUndefined();
    expect(knobsTaken(knobs, { shift: 3, style: 'gone', other: 1 })).toEqual({ shift: 3 });
  });
});

describe('the user’s model parameters over a knob', () => {
  it('are judged, laid under the manifest’s defaults, and the notch stays the graph’s', () => {
    expect(
      modelParamIssues(manifest, { params: { shift: 200, ghost: 1 } }).map((one) => one.field),
    ).toEqual(['params.shift', 'params.ghost']);
    const applied = applyModelParams(manifest, { params: { shift: 6, ghost: 1 } });
    expect(applied.defaults.params).toEqual({ shift: 6 });
    expect(recommendedParams(manifest).params?.shift).toBe(3);
    expect(recommendedParams(applied).params?.shift).toBe(6);
    expect(applyModelParams(manifest, { params: { ghost: 1 } })).toBe(manifest);
  });
});

describe('spliceKnob', () => {
  it('takes the link a node held and puts the new node in its place', () => {
    const graph = {
      '1': { class_type: 'Encode', inputs: { text: 'a' } },
      '2': { class_type: 'Sampler', inputs: { positive: ['1', 0] as const } },
    };
    spliceKnob(
      graph,
      {
        splice: {
          class: 'FluxGuidance',
          input: 'guidance',
          through: 'conditioning',
          at: { node: '2', input: 'positive' },
        },
      },
      6,
    );
    expect(graph['2'].inputs.positive).toEqual(['3', 0]);
    expect(graph).toHaveProperty('3', {
      class_type: 'FluxGuidance',
      inputs: { conditioning: ['1', 0], guidance: 6 },
    });
  });
});
