import { describe, expect, it } from 'vitest';

import { findClashes, knownFiles } from './known.ts';

const file = (folder: string, name: string, sha256: string, owner: string) => ({
  folder,
  name,
  sha256,
  owner,
});

describe('findClashes', () => {
  it('reports a file that shares folder and name with another sha256, ignoring case, and nothing else', () => {
    expect(
      findClashes([
        file('vae', 'ae.safetensors', '1', 'a'),
        file('vae', 'ae.safetensors', '1', 'b'),
        file('vae', 'AE.safetensors', '2', 'c'),
        file('vae/o__r', 'ae.safetensors', '3', 'd'),
        file('text_encoders', 'ae.safetensors', '4', 'e'),
      ]),
    ).toEqual(['vae/ae.safetensors: a (1) vs c (2)']);
  });
});

describe('knownFiles', () => {
  const manifest = (id: string | undefined, url: string) => ({
    manifest: {
      ...(id === undefined ? {} : { id }),
      sources: { vae: { folder: 'vae', variants: [{ url, sha256: '9' }] } },
    },
    owner: 'folder',
  });

  it('lists the files of every manifest and the post-processing list, leaves out the manifest being rebuilt', () => {
    const post = [file('upscale_models', 'up.pth', '5', 'postprocess')];
    const manifests = [
      manifest('keep', 'https://huggingface.co/o/r/resolve/main/ae%20x.safetensors'),
      manifest('rebuilt', 'https://huggingface.co/o/r/resolve/main/other.safetensors'),
      manifest(undefined, 'https://huggingface.co/o/r/resolve/main/anon.safetensors'),
    ];
    expect(knownFiles(manifests, post, 'rebuilt')).toEqual([
      file('vae', 'ae x.safetensors', '9', 'keep'),
      file('vae', 'anon.safetensors', '9', 'folder'),
      ...post,
    ]);
  });
});
