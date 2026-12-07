import { describe, expect, it } from 'vitest';

import { loaderRowOf, refusedNodeReason, roleOfOutput } from './held-loaders.ts';

import type { InputSpec, NodeClassSpec } from './adapter-object-info.ts';

const spec = (required: Record<string, InputSpec>, output: string[]): NodeClassSpec => ({
  input: { required },
  output,
});

describe('the role of a part', () => {
  it('keeps five words and makes any other type its own name in camel case', () => {
    expect(
      ['MODEL', 'CLIP', 'VAE', 'UPSCALE_MODEL', 'BACKGROUND_REMOVAL'].map(roleOfOutput),
    ).toEqual(['diffusion', 'textEncoder', 'vae', 'upscaler', 'cutout']);
    expect(roleOfOutput('CONTROL_NET')).toBe('controlNet');
    expect(roleOfOutput('SAM3D_BODY_MODEL')).toBe('sam3dBodyModel');
  });
});

describe('what a loader is', () => {
  it('holds a class with an empty file list and a model output, whatever its name', () => {
    expect(
      loaderRowOf('AnythingAtAll', spec({ file: [[]], depth: ['INT', {}] }, ['CONTROL_NET'])),
    ).toEqual({
      side: 'hold',
      role: 'controlNet',
      files: ['file'],
    });
  });

  it('leaves a class to the engine when it takes a link at its load', () => {
    expect(loaderRowOf('Linked', spec({ model: ['MODEL'], file: [[]] }, ['MODEL']))?.side).toBe(
      'own',
    );
  });

  it('knows no loader in a class that reads pictures, or lists files it made itself', () => {
    expect(loaderRowOf('LoadImage', spec({ image: [[]] }, ['IMAGE', 'MASK']))).toBeUndefined();
    expect(loaderRowOf('Plain', spec({ mode: [['base', 'fast']] }, ['MODEL']))).toBeUndefined();
    expect(loaderRowOf('VAELoader', spec({ vae_name: [['pixel_space']] }, ['VAE']))?.side).toBe(
      'hold',
    );
  });
});

describe('what a graph may not name', () => {
  it('refuses a hook and a torch compile, and no loader for its name', () => {
    expect(refusedNodeReason('CreateHookLora')).toBeDefined();
    expect(refusedNodeReason('TorchCompileModel')).toBeDefined();
    expect(
      ['ControlNetLoader', 'DiffControlNetLoader', 'LoraLoader'].map(refusedNodeReason),
    ).toEqual([undefined, undefined, undefined]);
  });
});
