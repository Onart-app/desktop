import { describe, expect, it } from 'vitest';

import { checkGraph } from './adapter-object-info.ts';

import type { ComfyGraph, NodeClassSpec } from './adapter-object-info.ts';

/** A small `/object_info`: a loader, a picture source and a sampler with every kind of input the check reads. */
const SPECS: Record<string, NodeClassSpec> = {
  Picker: {
    input: { required: { name: [['a.safetensors', 'b.safetensors']] } },
    output: ['MODEL'],
  },
  Pic: { input: { required: { file: [[]] } }, output: ['IMAGE'] },
  Mode: {
    input: {
      required: {
        mode: [
          'COMFY_DYNAMICCOMBO_V3',
          {
            options: [
              { key: 'on', inputs: { required: { temperature: ['FLOAT', { min: 0, max: 2 }] } } },
              { key: 'off', inputs: { required: {} } },
            ],
          },
        ],
      },
    },
    output: ['STRING'],
  },
  // a node that gives back the type it was given (a resize): matched to IMAGE or MASK
  Resize: {
    input: {
      required: { input: ['COMFY_MATCHTYPE_V3', { template: { allowed_types: 'IMAGE,MASK' } }] },
    },
    output: ['COMFY_MATCHTYPE_V3'],
  },
  Look: { input: { required: { image: ['IMAGE'] } }, output: ['INT'] },
  Sampler: {
    input: {
      required: {
        model: ['MODEL'],
        steps: ['INT', { min: 1, max: 100 }],
        cfg: ['FLOAT', { min: 0, max: 10 }],
        sampler: ['COMBO', { options: ['euler', 'dpmpp'] }],
        text: ['STRING'],
        flag: ['BOOLEAN'],
        images: [
          'COMFY_AUTOGROW_V3',
          {
            template: {
              names: ['image_1', 'image_2'],
              input: { required: { image: ['IMAGE'] } },
            },
          },
        ],
      },
      optional: { note: ['STRING'] },
    },
    output: ['LATENT'],
  },
};

const OPTIONS = { runtimeChoices: new Set(['Pic.file']) };

const graph = (): ComfyGraph => ({
  '1': { class_type: 'Picker', inputs: { name: 'a.safetensors' } },
  '2': { class_type: 'Pic', inputs: { file: 'anything.png' } },
  '3': {
    class_type: 'Sampler',
    inputs: {
      model: ['1', 0],
      steps: 20,
      cfg: 4.5,
      sampler: 'euler',
      text: 'a cat',
      flag: true,
      'images.image_1': ['2', 0],
    },
  },
});

/** The issues of the sample graph after `change` has edited it. */
const issues = (
  change: (g: ComfyGraph) => void,
  options: Parameters<typeof checkGraph>[2] = OPTIONS,
): string[] => {
  const g = graph();
  change(g);
  return checkGraph(g, SPECS, options);
};

const set = (g: ComfyGraph, id: string, key: string, value: unknown): void => {
  (g[id] as { inputs: Record<string, unknown> }).inputs[key] = value;
};

describe('checkGraph', () => {
  it('accepts a graph that fits, an optional input and an Autogrow slot', () => {
    expect(issues(() => undefined)).toEqual([]);
    expect(
      issues((g) => {
        set(g, '3', 'note', 'x');
      }),
    ).toEqual([]);
  });

  it('checks the inputs a dynamic combo’s chosen option brings, named after the combo', () => {
    const on = (inputs: Record<string, string | number>): ComfyGraph => ({
      '1': { class_type: 'Mode', inputs },
    });
    expect(checkGraph(on({ mode: 'on', 'mode.temperature': 0.5 }), SPECS, OPTIONS)).toEqual([]);
    expect(checkGraph(on({ mode: 'off', 'mode.temperature': 0.5 }), SPECS, OPTIONS)).toEqual([
      '1 Mode.mode.temperature: unknown input',
    ]);
    expect(checkGraph(on({ mode: 'maybe' }), SPECS, OPTIONS)).toEqual([
      '1 Mode.mode: "maybe" is not an option',
    ]);
    expect(checkGraph(on({ mode: 'on', 'mode.temperature': 3 }), SPECS, OPTIONS)).toEqual([
      '1 Mode.mode.temperature: 3 is outside 0..2',
    ]);
  });

  it('reports a missing required input and an unknown class', () => {
    expect(
      issues((g) => {
        delete g['3']?.inputs.steps;
      }),
    ).toEqual(['3 Sampler: missing required steps']);
    expect(
      issues((g) => {
        g['9'] = { class_type: 'Nope', inputs: {} };
      }),
    ).toEqual(['9: unknown class Nope']);
  });

  it('reports a number outside its range or of the wrong kind', () => {
    const found = issues((g) => {
      set(g, '3', 'steps', 1.5);
      set(g, '3', 'cfg', 11);
    });
    expect(found).toEqual([
      '3 Sampler.steps: expected INT, got 1.5',
      '3 Sampler.cfg: 11 is outside 0..10',
    ]);
  });

  it('reports a string or boolean of the wrong type', () => {
    const found = issues((g) => {
      set(g, '3', 'text', 4);
      set(g, '3', 'flag', 'yes');
    });
    expect(found).toEqual(['3 Sampler.text: expected STRING', '3 Sampler.flag: expected BOOLEAN']);
  });

  it('accepts a typed widget fed by a link of the same type, and reports one of another type', () => {
    const fed = (from: string) =>
      issues((g) => {
        g['4'] = { class_type: 'Mode', inputs: { mode: 'off' } };
        set(g, '3', 'text', [from, 0]);
      });
    expect(fed('4')).toEqual([]);
    expect(fed('2')).toEqual(['3 Sampler.text: links to 2[0] = IMAGE']);
  });

  it('reports a combo value that is not listed, in both spellings of a list', () => {
    const found = issues((g) => {
      set(g, '1', 'name', 'c.safetensors');
      set(g, '3', 'sampler', 'ddim');
    });
    expect(found).toEqual([
      '1 Picker.name: "c.safetensors" is not a listed choice',
      '3 Sampler.sampler: "ddim" is not a listed choice',
    ]);
  });

  it('does not check a runtime choice', () => {
    expect(
      issues((g) => {
        set(g, '2', 'file', 'x.png');
      }),
    ).toEqual([]);
    expect(issues(() => undefined, { runtimeChoices: new Set() })).toEqual([
      '2 Pic.file: "anything.png" is not a listed choice',
    ]);
  });

  it('lets a name the manifest offers through, for that input only', () => {
    const options = {
      runtimeChoices: OPTIONS.runtimeChoices,
      manifestChoices: { 'Picker.name': ['c.safetensors'] },
    };
    expect(
      issues((g) => {
        set(g, '1', 'name', 'c.safetensors');
      }, options),
    ).toEqual([]);
    expect(
      issues((g) => {
        set(g, '1', 'name', 'd.safetensors');
      }, options),
    ).toEqual(['1 Picker.name: "d.safetensors" is not a listed choice']);
    expect(
      issues((g) => {
        set(g, '3', 'sampler', 'c.safetensors');
      }, options),
    ).toEqual(['3 Sampler.sampler: "c.safetensors" is not a listed choice']);
  });

  it('reports an unknown input, an unknown Autogrow slot and a link to the wrong type', () => {
    const found = issues((g) => {
      set(g, '3', 'typo', 1);
      set(g, '3', 'images.image_9', ['2', 0]);
      set(g, '3', 'model', ['2', 0]);
    });
    expect(found).toEqual([
      '3 Sampler.model: links to 2[0] = IMAGE',
      '3 Sampler.typo: unknown input',
      '3 Sampler.images.image_9: unknown input',
    ]);
  });

  it('reports a value where a link is expected and a link to a missing node', () => {
    const found = issues((g) => {
      set(g, '3', 'model', 'a.safetensors');
      set(g, '3', 'images.image_2', ['77', 0]);
    });
    expect(found).toEqual([
      '3 Sampler.model: expected a MODEL link, got "a.safetensors"',
      '3 Sampler.images.image_2: links to 77[0] = undefined',
    ]);
  });

  it('follows a matched type to what the node was given: a resize of a picture is a picture, never a model', () => {
    const resized = (id: string, input: string, link: [string, number]): string[] =>
      issues((g) => {
        g['8'] = { class_type: 'Resize', inputs: { input: ['2', 0] } };
        g['9'] = { class_type: 'Resize', inputs: { input: ['8', 0] } };
        set(g, id, input, link);
      });
    expect(resized('3', 'images.image_1', ['9', 0])).toEqual([]);
    expect(resized('3', 'model', ['9', 0])).toEqual(['3 Sampler.model: links to 9[0] = IMAGE']);
    expect(resized('8', 'input', ['1', 0])).toEqual([
      '8 Resize.input: links to 1[0] = MODEL, not IMAGE,MASK',
      '9 Resize.input: links to 8[0] = MODEL, not IMAGE,MASK',
    ]);
  });
});
