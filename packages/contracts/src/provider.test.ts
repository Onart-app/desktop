import { describe, expect, it } from 'vitest';

import { LoraHubSchema } from './manifest-loras.ts';
import { ModelSourceSchema } from './manifest-sources.ts';
import { civitaiBasesOf } from './lora-hub.ts';
import { civitaiModelOf, civitaiVersionOf, providerOfRepo } from './provider.ts';

describe('the provider of a repo id', () => {
  it('reads a Civitai model only from the studio’s own namespace and a number', () => {
    expect(providerOfRepo('civitai/123')).toBe('civitai');
    expect(civitaiModelOf('civitai/123')).toBe(123);
    // a Hugging Face account that happens to be named civitai is no Civitai model
    expect(providerOfRepo('civitai/some-repo')).toBe('huggingface');
    expect(civitaiModelOf('owner/123')).toBeUndefined();
  });

  it('reads the version from a file path of the form <version id>/<name>', () => {
    expect(civitaiVersionOf('456/lora.safetensors')).toBe(456);
    expect(civitaiVersionOf('v2/lora.safetensors')).toBeUndefined();
    expect(civitaiVersionOf('456/sub/lora.safetensors')).toBeUndefined();
  });
});

describe('the Civitai base names of a model’s hub', () => {
  it('takes them from the family’s Hugging Face bases, each once, none for a family Civitai has no name for', () => {
    const flux = LoraHubSchema.parse({
      baseModels: ['black-forest-labs/FLUX.1-dev', 'black-forest-labs/FLUX.1-schnell'],
    });
    const qwen = LoraHubSchema.parse({ baseModels: ['Qwen/Qwen-Image-2.1'] });

    expect(civitaiBasesOf(flux)).toEqual(['Flux.1 D', 'Flux.1 S']);
    expect(civitaiBasesOf(qwen)).toEqual([]);
    expect(civitaiBasesOf(undefined)).toEqual([]);
  });

  it('lets the manifest name its own, and an empty list says the family has none', () => {
    const own = LoraHubSchema.parse({ baseModels: ['a/b'], civitaiBases: ['Chroma'] });
    const none = LoraHubSchema.parse({
      baseModels: ['black-forest-labs/FLUX.1-dev'],
      civitaiBases: [],
    });

    expect(civitaiBasesOf(own)).toEqual(['Chroma']);
    expect(civitaiBasesOf(none)).toEqual([]);
  });
});

describe('a model source from Civitai', () => {
  const sha256 = 'a'.repeat(64);
  const source = (url: string) =>
    ModelSourceSchema.safeParse({ url, bytes: 1_000, sha256, folder: 'loras/civitai/1/2' });

  it('accepts one version’s file address and refuses any other form of the host', () => {
    expect(source('https://civitai.com/api/download/models/2').success).toBe(true);
    expect(source('https://civitai.com/api/download/models/2?token=abc').success).toBe(false);
    expect(source('https://civitai.com/api/download/models/latest').success).toBe(false);
    expect(source('https://civitai.com.evil.example/api/download/models/2').success).toBe(false);
  });
});
