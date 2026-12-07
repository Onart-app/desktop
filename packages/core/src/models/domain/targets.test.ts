import { describe, expect, it } from 'vitest';

import { FAKE_SOURCES, makeFakeAdapter } from '../../testing/index.ts';
import { modelTargets } from './targets.ts';

const quantized = makeFakeAdapter(undefined, FAKE_SOURCES).manifest;
const plain = makeFakeAdapter().manifest;

describe('modelTargets', () => {
  it('lists one file per role × variant, in the manifest order: 3 + 2 + 1', () => {
    const [target] = modelTargets([quantized], []);

    expect(target).toMatchObject({ id: 'fake-model', kind: 'model' });
    expect(target?.files.map((f) => [f.role, f.variant?.id, f.name])).toEqual([
      ['diffusion', 'bf16', 'fake_bf16.safetensors'],
      ['diffusion', 'int8', 'fake_int8.safetensors'],
      ['diffusion', 'int4', 'fake_int4.safetensors'],
      ['textEncoder', 'bf16', 'fake_te_bf16.safetensors'],
      ['textEncoder', 'int8', 'fake_te_int8.safetensors'],
      ['vae', 'bf16', 'fake_vae.safetensors'],
    ]);
    expect(target?.files[0]).toMatchObject({
      folder: 'diffusion_models',
      bytes: 400,
      sha256: 'b'.repeat(64),
    });
  });

  it('carries the manifest facts of each variant and flags the default as chosen when nothing is set', () => {
    const [target] = modelTargets([quantized], []);
    const variant = (role: string, id: string) =>
      target?.files.find((f) => f.role === role && f.variant?.id === id)?.variant;

    expect(variant('diffusion', 'int8')).toEqual({
      id: 'int8',
      label: 'INT8',
      origin: 'official',
      cpu: false,
      default: true,
      chosen: true,
    });
    expect(variant('diffusion', 'int4')).toMatchObject({
      origin: 'community',
      default: false,
      chosen: false,
    });
    expect(variant('textEncoder', 'bf16')).toMatchObject({ cpu: true, chosen: false });
    expect(variant('vae', 'bf16')).toMatchObject({ default: true, chosen: true });
  });

  it('flags the chosen variant per role, and treats a stale or unknown choice as the default', () => {
    const chosenIds = (chosen: Record<string, Record<string, string>>) =>
      modelTargets([quantized], [], chosen)[0]
        ?.files.filter((f) => f.variant?.chosen)
        .map((f) => `${f.role}/${String(f.variant?.id)}`);

    expect(chosenIds({ 'fake-model': { diffusion: 'int4', textEncoder: 'bf16' } })).toEqual([
      'diffusion/int4',
      'textEncoder/bf16',
      'vae/bf16',
    ]);
    expect(chosenIds({ 'fake-model': { diffusion: 'gone', lora: 'x' } })).toEqual([
      'diffusion/int8',
      'textEncoder/int8',
      'vae/bf16',
    ]);
    expect(chosenIds({ 'another-model': { diffusion: 'int4' } })).toEqual([
      'diffusion/int8',
      'textEncoder/int8',
      'vae/bf16',
    ]);
  });

  it('skips a manifest without sources, and gives a post-processing file no variant', () => {
    const targets = modelTargets(
      [plain, quantized],
      [
        {
          kind: 'upscale-2048',
          file: 'up.pth',
          source: {
            url: 'https://huggingface.co/o/r/resolve/0123456789abcdef0123456789abcdef01234567/up.pth',
            bytes: 7,
            sha256: 'a'.repeat(64),
            folder: 'upscale_models',
          },
        },
      ],
    );

    expect(targets.map((t) => [t.id, t.kind, t.files.length])).toEqual([
      ['fake-model', 'model', 6],
      ['upscale-2048', 'postprocess', 1],
    ]);
    expect(targets[1]?.files[0]).not.toHaveProperty('variant');
  });
});
