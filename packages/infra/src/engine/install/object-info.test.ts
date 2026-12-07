import { describe, expect, it } from 'vitest';

import { reduceObjectInfo } from './object-info.ts';

describe('reduceObjectInfo', () => {
  const answer: Parameters<typeof reduceObjectInfo>[1] = {
    SaveImage: { input: { required: { images: ['IMAGE'] } }, output: [] },
    EmptyLatentImage: {
      input: { required: { width: ['INT', { default: 1 }] }, optional: { x: ['INT'] } },
      output: ['LATENT'],
    },
    EmptyAceStepLatentAudio: { input: { required: {} }, output: ['LATENT'] },
    PaidNode: { input: { required: {} }, output: ['IMAGE'], api_node: true },
    SomethingElse: { input: { required: {} }, output: [] },
  };

  it('keeps every class name, lists the API nodes and keeps specs for the allow-listed classes only', () => {
    const fixture = reduceObjectInfo('0.40.0', answer);
    expect(fixture.comfyui).toBe('0.40.0');
    expect(fixture.classes).toEqual([
      'EmptyAceStepLatentAudio',
      'EmptyLatentImage',
      'PaidNode',
      'SaveImage',
      'SomethingElse',
    ]);
    expect(fixture.apiNodes).toEqual(['PaidNode']);
    expect(Object.keys(fixture.specs)).toEqual([
      'EmptyAceStepLatentAudio',
      'EmptyLatentImage',
      'SaveImage',
    ]);
    expect(fixture.specs.EmptyLatentImage).toEqual({
      input: { required: { width: ['INT', { default: 1 }] }, optional: { x: ['INT'] } },
      output: ['LATENT'],
    });
  });

  it('keeps a spec for every class when asked for the whole node list', () => {
    const fixture = reduceObjectInfo('0.40.0', answer, { all: true });
    expect(Object.keys(fixture.specs)).toEqual(fixture.classes);
  });

  it('throws when an allowed class has no inputs or outputs', () => {
    expect(() => reduceObjectInfo('0.40.0', { SaveImage: {} })).toThrow(/SaveImage/);
  });
});
