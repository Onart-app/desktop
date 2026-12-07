import { describe, expect, it } from 'vitest';

import { fakeCommit, fakeSha, listedRepoOf } from '../../hub/testing/index.ts';
import {
  entriesOfBirefnet,
  entriesOfDecoderTree,
  entriesOfLightTae,
  entriesOfOpenModelDb,
} from './sources.ts';

import type { OpenModelRaw } from './sources.ts';

const resource = (urls: string[], type = 'pth', platform = 'pytorch') => ({
  platform,
  type,
  bytes: 1234,
  sha256: fakeSha(urls[0] ?? 'x'),
  urls,
});

const model = (id: string, overrides: Partial<OpenModelRaw> = {}): OpenModelRaw => ({
  id,
  name: id,
  tags: [],
  resources: [],
  ...overrides,
});

describe('entriesOfOpenModelDb', () => {
  const GITHUB = 'https://github.com/o/r/releases/download/v1/4x_Good.pth';
  const HUB = 'https://huggingface.co/o/r/resolve/main/4x_Hub.safetensors?download=true';
  const entries = entriesOfOpenModelDb([
    model('4x-Good', { architecture: 'esrgan', scale: 4, resources: [resource([GITHUB])] }),
    model('4x-Hub', { resources: [resource(['https://mega.nz/x', HUB], 'safetensors')] }),
    model('4x-Drive', { resources: [resource(['https://drive.google.com/open?id=1'])] }),
    model('1x-Onnx', { resources: [resource([GITHUB], 'onnx', 'onnx')] }),
    model('4x-Former', {
      architecture: 'SRFormer',
      resources: [resource([GITHUB.replace('Good', 'Former')])],
    }),
  ]);
  const byName = (name: string) => entries.find((entry) => entry.name === name);

  it('takes a direct file only from GitHub releases and Hugging Face, with the size and hash the list promises', () => {
    expect(byName('4x-Good')).toMatchObject({
      kind: 'upscaler',
      file: '4x_Good.pth',
      fetch: { url: GITHUB, bytes: 1234 },
      page: 'https://openmodeldb.info/models/4x-Good',
    });
    expect(byName('4x-Hub')?.fetch).toMatchObject({
      url: 'https://huggingface.co/o/r/resolve/main/4x_Hub.safetensors',
    });
  });

  it('lists a model with no file to fetch (a drive link, ONNX only) as a row with no fetch', () => {
    expect(byName('4x-Drive')?.fetch).toBeUndefined();
    expect(byName('1x-Onnx')?.fetch).toBeUndefined();
  });

  it('marks an architecture the engine does not read, whatever its case, and no other', () => {
    expect(byName('4x-Former')).toMatchObject({ reason: 'engine-unreadable', detail: 'SRFormer' });
    expect(byName('4x-Good')?.reason).toBeUndefined();
  });
});

describe('entriesOfBirefnet', () => {
  const repo = listedRepoOf('Comfy-Org/BiRefNet', {
    sha: fakeCommit('birefnet'),
    siblings: [
      { path: 'birefnet.safetensors', bytes: 10, sha256: fakeSha('a') },
      { path: 'lite.safetensors', bytes: 10, sha256: fakeSha('b') },
      { path: 'other.safetensors', bytes: 10, sha256: fakeSha('c') },
      { path: 'README.md' },
    ],
  });
  const stock = {
    'bb.layers.1.blocks.0.attn.relative_position_index': { shape: [1] },
    'bb.patch_embed.proj.weight': { shape: [192, 3, 4, 4] },
  };
  const entries = entriesOfBirefnet(
    repo,
    new Map<string, unknown>([
      ['birefnet.safetensors', stock],
      ['lite.safetensors', { ...stock, 'bb.patch_embed.proj.weight': { shape: [96, 3, 4, 4] } }],
      ['other.safetensors', { 'something.else': { shape: [1] } }],
    ]),
  );

  it('keeps the stock architecture, flat in the folder for ComfyUI’s own repo, and refuses what the loader would not read', () => {
    const named = (file: string) =>
      entries.find((entry) => entry.fetch && 'path' in entry.fetch && entry.fetch.path === file);
    expect(named('birefnet.safetensors')).toMatchObject({
      kind: 'cutout',
      file: 'birefnet.safetensors',
    });
    expect(named('birefnet.safetensors')?.reason).toBeUndefined();
    expect(named('lite.safetensors')).toMatchObject({
      reason: 'not-a-model',
      detail: 'patch-embed',
    });
    expect(named('other.safetensors')).toMatchObject({
      reason: 'not-a-model',
      detail: 'not-birefnet',
    });
    expect(entries).toHaveLength(3);
  });

  it('places another repo’s file under its own folder, so two repos never clash', () => {
    const other = listedRepoOf('ZhengPeng7/BiRefNet', {
      siblings: [{ path: 'model.safetensors', bytes: 10, sha256: fakeSha('d') }],
    });
    expect(entriesOfBirefnet(other, new Map())[0]?.file).toBe(
      'hf/ZhengPeng7/BiRefNet/model.safetensors',
    );
  });
});

describe('the preview decoders', () => {
  it('pins a GitHub tree file to the commit it was read at and checks it by its git blob id', () => {
    const commit = fakeCommit('tree');
    const blob = 'b'.repeat(40);
    const [only, ...rest] = entriesOfDecoderTree({
      repo: 'madebyollin/taesd',
      commit,
      files: [
        { path: 'taesd_decoder.pth', bytes: 99, blob },
        { path: 'taesd_encoder.pth', bytes: 99, blob },
        { path: 'README.md', bytes: 5, blob },
      ],
    });
    expect(rest).toEqual([]);
    expect(only).toMatchObject({
      kind: 'preview-decoder',
      file: 'taesd_decoder.pth',
      fetch: {
        url: `https://github.com/madebyollin/taesd/raw/${commit}/taesd_decoder.pth`,
        bytes: 99,
        gitBlob: blob,
      },
    });
  });

  it('takes only the lighttae weights of the repo, pinned at its commit', () => {
    const sha = fakeCommit('light');
    const entries = entriesOfLightTae(
      listedRepoOf('lightx2v/Autoencoders', {
        sha,
        siblings: [
          { path: 'lighttaew2_1.safetensors', bytes: 50, sha256: fakeSha('l') },
          { path: 'vae.safetensors', bytes: 50, sha256: fakeSha('v') },
        ],
      }),
    );
    expect(entries.map((entry) => entry.file)).toEqual(['lighttaew2_1.safetensors']);
    expect(entries[0]?.fetch).toMatchObject({
      url: `https://huggingface.co/lightx2v/Autoencoders/resolve/${sha}/lighttaew2_1.safetensors`,
    });
  });
});
