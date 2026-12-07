import { ManifestSchema, otherModelRequest, validateRequest } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeFakeAdapter } from '../testing/index.ts';
import { describeModel } from './model-info.ts';

import type { Manifest, StoredGenerationRequest } from '@onart/contracts';

const fake = (): Manifest => makeFakeAdapter().manifest;

/** A model that takes no LoRA, no negative and only plain text: nothing of the stored request fits it but its prompt. */
const plain = (): Manifest =>
  ManifestSchema.parse({
    id: 'plain',
    version: '1.0.0',
    label: 'Plain model',
    engine: 'plain',
    license: { name: 'test', commercial: 'yes' },
    modes: { pattern: {} },
    features: { negative: false, transparent: false, seed: true },
    limits: { minSide: 128, maxSide: 512, multipleOf: 8 },
    defaults: { steps: 8, cfg: 3 },
    profiles: {
      sketch: { longSide: 256, steps: 4 },
      standard: { longSide: 512 },
      detail: { longSide: 512, steps: 12 },
    },
  });

const STORED = {
  projectId: 'prj_0000000001',
  threadId: 'thr_0000000001',
  author: 'agent:x',
  model: 'elsewhere',
  mode: 'edit',
  prompt: 'a fox',
  negative: 'blurry',
  profile: 'turbo',
  size: 2048,
  advanced: { steps: 30, cfg: 6, sampler: 'er_sde', params: { shift: 3 } },
  loras: [{ name: 'ink', strength: 0.8 }],
  transparent: true,
} as StoredGenerationRequest;

describe('retargetRequest against a real manifest', () => {
  it.each([
    ['one that lacks its profile, sampler and LoRAs', fake()],
    ['one that takes almost nothing', plain()],
  ])('gives a request that %s accepts', (_name, manifest) => {
    const target = describeModel(manifest);
    const result = otherModelRequest(
      { id: 'frm_0000000001', projectId: STORED.projectId, threadId: STORED.threadId, seed: 5 },
      { ...STORED, mode: 't2i' },
      target,
    );

    expect(result.ok && validateRequest(result.request, manifest)).toEqual([]);
    expect(result.ok && result.dropped).toEqual(
      expect.arrayContaining(['profile', 'sampler', 'loras']),
    );
  });
});
