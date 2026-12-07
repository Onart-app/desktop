import { describe, expect, it } from 'vitest';

import {
  collisionFolder,
  FileRefusal,
  parseTemplateUrl,
  pinFile,
  quantSiblings,
  splitQuant,
  variantName,
} from './files.ts';

import type { RepoView } from './files.ts';

const sha = (digit: string): string => digit.repeat(64);

const view: RepoView = {
  id: 'Comfy-Org/repo',
  sha: 'a'.repeat(40),
  gated: false,
  files: [
    { path: 'README.md', bytes: 10 },
    { path: 'split_files/diffusion_models/m_bf16.safetensors', bytes: 300, sha256: sha('1') },
    {
      path: 'split_files/diffusion_models/m_int8_convrot.safetensors',
      bytes: 150,
      sha256: sha('2'),
    },
    { path: 'split_files/diffusion_models/m_nvfp4.safetensors', bytes: 80, sha256: sha('3') },
    { path: 'split_files/diffusion_models/m_fp8.gguf', bytes: 120, sha256: sha('4') },
    { path: 'split_files/diffusion_models/m.safetensors', bytes: 310, sha256: sha('5') },
    { path: 'split_files/diffusion_models/other_fp16.safetensors', bytes: 200, sha256: sha('6') },
    { path: 'split_files/diffusion_models/m_fp16.safetensors', bytes: 301 },
    { path: 'split_files/vae/m_bf16.safetensors', bytes: 20, sha256: sha('7') },
  ],
};

describe('parseTemplateUrl', () => {
  it('reads the repo, the revision and the path, dropping the query', () => {
    expect(
      parseTemplateUrl(
        'https://huggingface.co/Comfy-Org/flux1-schnell/resolve/main/flux1-schnell-fp8.safetensors?download=true',
      ),
    ).toEqual({
      repo: 'Comfy-Org/flux1-schnell',
      revision: 'main',
      path: 'flux1-schnell-fp8.safetensors',
    });
    expect(
      parseTemplateUrl(
        'https://huggingface.co/a/b/resolve/abc123/split_files/vae/ae%20x.safetensors',
      ).path,
    ).toBe('split_files/vae/ae x.safetensors');
  });

  it('refuses a URL off huggingface.co', () => {
    expect(() => parseTemplateUrl('https://example.com/a/b/resolve/main/x.safetensors')).toThrow(
      FileRefusal,
    );
    expect(() => parseTemplateUrl('https://huggingface.co.evil.test/a/b/resolve/main/x')).toThrow(
      /not a huggingface/,
    );
  });
});

describe('pinFile', () => {
  it('pins at the commit with the size and the LFS sha256', () => {
    expect(pinFile(view, 'split_files/diffusion_models/m_bf16.safetensors')).toEqual({
      repo: 'Comfy-Org/repo',
      path: 'split_files/diffusion_models/m_bf16.safetensors',
      name: 'm_bf16.safetensors',
      url: `https://huggingface.co/Comfy-Org/repo/resolve/${'a'.repeat(40)}/split_files/diffusion_models/m_bf16.safetensors`,
      bytes: 300,
      sha256: sha('1'),
    });
  });

  it.each([
    ['a gated repo', { ...view, gated: true }, 'split_files/vae/m_bf16.safetensors', 'gated'],
    ['a file the repo lacks', view, 'nope.safetensors', 'file-missing'],
    ['a file with no LFS hash', view, 'README.md', 'no-hash'],
  ])('refuses %s', (_name, repo, path, code) => {
    expect(() => pinFile(repo, path)).toThrow(expect.objectContaining({ code }));
  });
});

describe('splitQuant', () => {
  it.each([
    ['z_image_turbo_bf16.safetensors', 'z_image_turbo', 'bf16'],
    ['z_image_turbo_int8_convrot.safetensors', 'z_image_turbo', 'int8_convrot'],
    ['flux1-schnell-fp8.safetensors', 'flux1-schnell', 'fp8'],
    ['t5xxl_fp8_e4m3fn_scaled.safetensors', 't5xxl', 'fp8_e4m3fn_scaled'],
    ['qwen_3_4b.safetensors', 'qwen_3_4b', ''],
    ['model_scaled.safetensors', 'model_scaled', ''],
  ])('%s → %s + %s', (name, base, quant) => {
    expect(splitQuant(name)).toEqual({ base, quant });
  });
});

describe('quantSiblings', () => {
  it('offers the files of the same folder that differ only by a quant suffix, with a hash, a 4-bit float included, never a GGUF', () => {
    const own = pinFile(view, 'split_files/diffusion_models/m_bf16.safetensors');
    expect(quantSiblings(view, own).map((one) => one.name)).toEqual([
      'm_int8_convrot.safetensors',
      'm_nvfp4.safetensors',
    ]);
  });

  it('does not offer a file with no quant suffix (another kind of file) or one in another folder', () => {
    const own = pinFile(view, 'split_files/diffusion_models/m_int8_convrot.safetensors');
    expect(quantSiblings(view, own).map((one) => one.name)).toEqual([
      'm_bf16.safetensors',
      'm_nvfp4.safetensors',
    ]);
  });
});

describe('variantName', () => {
  it('names the variant after its quant suffix, the review first, "base" for a file with none', () => {
    expect(variantName('m_bf16.safetensors')).toEqual({ id: 'bf16', label: 'BF16' });
    expect(variantName('m_int8_convrot.safetensors')).toEqual({
      id: 'int8_convrot',
      label: 'INT8 CONVROT',
    });
    expect(variantName('m_fp8_e4m3fn_scaled.safetensors')).toEqual({
      id: 'fp8_e4m3fn_scaled',
      label: 'FP8',
    });
    expect(variantName('ae.safetensors')).toEqual({ id: 'base', label: 'Base' });
    expect(variantName('ae.safetensors', { id: 'fp32', label: 'FP32' })).toEqual({
      id: 'fp32',
      label: 'FP32',
    });
  });
});

describe('collisionFolder', () => {
  const file = (sha256: string, name = 'ae.safetensors') =>
    pinFile({ ...view, files: [{ path: name, bytes: 5, sha256 }] }, name);
  const known = [{ folder: 'vae', name: 'ae.safetensors', sha256: sha('1'), owner: 'other' }];

  it('sends a same-named file with another sha256 to <owner>__<repo>', () => {
    expect(collisionFolder('vae', [file(sha('2'))], known)).toBe('Comfy-Org__repo');
  });

  it('leaves the same file, another folder and another name alone, and ignores case as Windows does', () => {
    expect(collisionFolder('vae', [file(sha('1'))], known)).toBeUndefined();
    expect(collisionFolder('text_encoders', [file(sha('2'))], known)).toBeUndefined();
    expect(collisionFolder('vae', [file(sha('2'), 'other.safetensors')], known)).toBeUndefined();
    expect(collisionFolder('vae', [file(sha('2'), 'AE.safetensors')], known)).toBe(
      'Comfy-Org__repo',
    );
  });
});
