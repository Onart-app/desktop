/**
 * The repos of the LoRA hub tests: a Qwen-like file with a card, a 2512-shaped one the hub must hide, an
 * edit LoRA, an `nsfw`-tagged one, a gated one, a two-file repo, a repo with no weights, a stub-shaped LoRA and a big
 * one to hold open. Headers come from the LoRA-header builders of `lora-headers.ts`; bytes are never a real model.
 */
import { makeSampleImage } from '@onart/infra/testing';

import { kreaHeader, qwenHeader, stubHeader } from './lora-headers.ts';
import { safetensorsBytes } from './safetensors.ts';

import type { FakeHfOptions, FakeRepo } from './fake-hf.ts';

/** The HF base model the Qwen-Image 2.1 manifest names. */
const QWEN_BASE = 'Qwen/Qwen-Image-2.1';
/** The base the test registry gives the stub model's `loras.hub`. */
export const STUB_BASE = 'test/stub-base';

/** The README of `acme/qwen-ink`: front matter, a heading, a picture, a link and a trigger line. */
const INK_README = [
  '---',
  'license: apache-2.0',
  '---',
  '# Ink wash',
  '![sample](images/fox.png)',
  'A [wash style](https://example.test/wash) for Qwen-Image.',
  'Trigger word: `inkwash`',
].join('\n');

/** Every repo and the lists that name them. */
export const hubRepos = async (): Promise<FakeHfOptions> => {
  // 2400 × 1600 so every preview size (256, 768, 1600) is a real shrink; the bird (48 × 64) is smaller than all of them
  const fox = await makeSampleImage({ format: 'png', width: 2400, height: 1600, seed: 1 });
  const bird = await makeSampleImage({ format: 'png', width: 48, height: 64, seed: 2 });
  const qwen = (data: string) => safetensorsBytes(qwenHeader(), data);
  const repos: FakeRepo[] = [
    {
      id: 'acme/qwen-ink',
      license: 'apache-2.0',
      instancePrompt: 'inkwash',
      likes: 40,
      downloads: 900,
      widget: [{ text: 'inkwash, a fox in the snow', output: 'images/fox.png' }],
      readme: INK_README,
      files: { 'qwen-ink.safetensors': qwen('ink-weights'), 'images/fox.png': fox },
    },
    {
      id: 'acme/old-2512',
      files: {
        'old.safetensors': safetensorsBytes(qwenHeader({ blocks: 60, inDim: 3072 }), 'old'),
      },
    },
    {
      id: 'acme/qwen-edit',
      pipelineTag: 'image-to-image',
      files: { 'edit.safetensors': qwen('edit-weights') },
    },
    {
      id: 'acme/spicy',
      tags: ['lora', 'nsfw'],
      files: { 'spicy.safetensors': qwen('spicy-weights'), 'samples/bird.png': bird },
    },
    { id: 'acme/gated', gated: 'auto', files: { 'gated.safetensors': qwen('gated-weights') } },
    {
      id: 'acme/two-files',
      files: {
        'a/pytorch_lora_weights.safetensors': qwen('two-a'),
        'b/pytorch_lora_weights.safetensors': qwen('two-b'),
      },
    },
    { id: 'acme/no-weights', files: { 'notes.txt': Buffer.from('no weights here') } },
    {
      id: 'acme/krea-only',
      files: { 'krea.safetensors': safetensorsBytes(kreaHeader(), 'krea') },
    },
    {
      id: 'acme/big-qwen',
      files: { 'big.safetensors': qwen('b'.repeat(40_000)) },
    },
    {
      id: 'acme/stub-style',
      instancePrompt: 'stubby',
      files: { 'stub-style.safetensors': safetensorsBytes(stubHeader(), 'stub-weights') },
    },
  ];
  return {
    repos,
    lists: {
      [QWEN_BASE]: [
        'acme/qwen-ink',
        'acme/old-2512',
        'acme/qwen-edit',
        'acme/spicy',
        'acme/gated',
        'acme/two-files',
        'acme/no-weights',
        'acme/krea-only',
        'acme/big-qwen',
      ],
      [STUB_BASE]: ['acme/stub-style'],
    },
  };
};
