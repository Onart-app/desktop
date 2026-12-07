import { describe, expect, it } from 'vitest';

import { frameKey } from '../../frames/index.ts';
import { makeFakeAdapter } from '../../testing/index.ts';
import { resolveRequest } from './resolve-request.ts';

import type { GenerationRequest, ManifestKnobs } from '@onart/contracts';

const { manifest } = makeFakeAdapter();

const REQUEST: GenerationRequest = {
  projectId: 'prj_0000000001',
  threadId: 'thr_0000000001',
  model: 'fake-model',
  mode: 't2i',
  prompt: 'a yellow coin',
};

describe("the model's own knobs", () => {
  const knobs: ManifestKnobs = {
    shift: { kind: 'number', default: 3, min: 0, max: 100, step: 0.01, track: [0, 10] },
    style: { kind: 'choice', default: 'regular', options: ['regular', 'nested'] },
  };
  const resolutionOf = (params: Record<string, number | string> | undefined, lead = {}) => {
    const withKnobs = {
      ...manifest,
      knobs,
      defaults: {
        ...manifest.defaults,
        ...(Object.keys(lead).length === 0 ? {} : { params: lead }),
      },
    };
    return resolveRequest({
      request: { ...REQUEST, ...(params === undefined ? {} : { advanced: { params } }) },
      manifest: withKnobs,
      adapterVersion: '2.0.0+lock.test',
      images: { refs: [] },
      loras: [],
    });
  };
  const resolveKnobs = (params: Record<string, number | string> | undefined, lead = {}) =>
    resolutionOf(params, lead).job(7, 'job_0000000001');

  it('keeps a knob only where it departs from the graph, so a value equal to it is the same frame', () => {
    const none = resolveKnobs(undefined);
    expect(none.params).toBeUndefined();
    expect(resolveKnobs({ shift: 3, style: 'regular' })).toEqual(none);
    expect(frameKey(resolveKnobs({ shift: 3 }))).toBe(frameKey(none));
    const moved = resolveKnobs({ shift: 5 });
    expect(moved.params).toEqual({ shift: 5 });
    expect(frameKey(moved)).not.toBe(frameKey(none));
  });

  it('reads a value on the same step of the slider as the default as no departure', () => {
    expect(resolveKnobs({ shift: 3.000000000000001 }).params).toBeUndefined();
  });

  it('leaves out what the model does not take, with a warning, and the job is as without it', () => {
    expect(resolveKnobs({ ghost: 2, shift: 500 })).toEqual(resolveKnobs(undefined));
    expect(resolutionOf({ ghost: 2, shift: 500 }).warnings).toHaveLength(2);
    expect(resolutionOf({ shift: 5 }).warnings).toEqual([]);
  });

  it("lays the user's model default under the request's own, and hashes it", () => {
    expect(resolveKnobs(undefined, { shift: 6 }).params).toEqual({ shift: 6 });
    expect(resolveKnobs({ shift: 2 }, { shift: 6 }).params).toEqual({ shift: 2 });
    // asking the graph's own value against his default is the way back to it
    expect(resolveKnobs({ shift: 3 }, { shift: 6 }).params).toBeUndefined();
  });
});
