import { describe, expect, it } from 'vitest';

import { estimateNeedMb, HEADROOM_MB, offeredContexts } from './estimate.ts';

import type { GgufFacts } from '@onart/contracts';

const MIB = 1024 * 1024;

const QWEN: GgufFacts = {
  architecture: 'qwen35',
  blockCount: 32,
  headCount: 16,
  headCountKv: 4,
  keyLength: 256,
  valueLength: 256,
  fullAttentionInterval: 4,
};

describe('estimateNeedMb', () => {
  it('adds the weights, the projector, the KV cache of the full-attention layers and the headroom', () => {
    // 8 of 32 layers keep a cache: 8 × 4 heads × (256 + 256) × 2 B × 8192 tokens = 256 MiB
    const need = estimateNeedMb({
      modelBytes: 3500 * MIB,
      projectorBytes: 640 * MIB,
      facts: QWEN,
      context: 8192,
    });
    expect(need).toBe(3500 + 640 + 256 + HEADROOM_MB);
  });

  it('puts Qwen3.5-4B Q6_K with its projector at 8k near the 4.7 GiB of the spec', () => {
    const need = estimateNeedMb({
      modelBytes: 3_500_000_000,
      projectorBytes: 672_423_616,
      facts: QWEN,
      context: 8192,
    });
    expect(need / 1024).toBeCloseTo(4.7, 0);
  });

  it('grows with the context and rounds up to whole MiB', () => {
    const at = (context: number): number =>
      estimateNeedMb({ modelBytes: 1000 * MIB + 1, facts: QWEN, context });
    expect(at(16_384) - at(8192)).toBe(256);
    expect(at(4096)).toBe(1001 + 128 + HEADROOM_MB);
  });

  it('counts every layer when the model has no full-attention interval', () => {
    const facts: GgufFacts = {
      architecture: 'gemma4',
      blockCount: 32,
      headCount: 16,
      headCountKv: 4,
      keyLength: 256,
      valueLength: 256,
    };
    // 32 layers × 4 heads × 512 × 2 B × 8192 = 1 GiB
    expect(estimateNeedMb({ modelBytes: 0, facts, context: 8192 })).toBe(1024 + HEADROOM_MB);
  });

  it('sums a per-layer head count and ignores the interval then (zeros mark layers with no cache)', () => {
    const facts: GgufFacts = {
      ...QWEN,
      headCountKv: [4, 0, 0, 0, 4, 0, 0, 0],
      fullAttentionInterval: 4,
    };
    // (4 + 4) heads × 512 × 2 B × 8192 = 64 MiB
    expect(estimateNeedMb({ modelBytes: 0, facts, context: 8192 })).toBe(64 + HEADROOM_MB);
  });

  it('takes the head size from the embedding when the file gives no key and value lengths', () => {
    const facts: GgufFacts = {
      architecture: 'llama',
      blockCount: 10,
      embeddingLength: 4096,
      headCount: 32,
      headCountKv: 8,
    };
    // head size 128: 10 × 8 × 256 × 2 B × 8192 = 320 MiB
    expect(estimateNeedMb({ modelBytes: 0, facts, context: 8192 })).toBe(320 + HEADROOM_MB);
  });

  it('guesses a tenth of the model per 8k when the header is missing or too thin', () => {
    expect(estimateNeedMb({ modelBytes: 1000 * MIB, context: 8192 })).toBe(
      1000 + 100 + HEADROOM_MB,
    );
    expect(estimateNeedMb({ modelBytes: 1000 * MIB, context: 16_384 })).toBe(
      1000 + 200 + HEADROOM_MB,
    );
    expect(
      estimateNeedMb({
        modelBytes: 1000 * MIB,
        facts: { architecture: 'qwen35' },
        context: 8192,
      }),
    ).toBe(1000 + 100 + HEADROOM_MB);
  });
});

describe('offeredContexts', () => {
  const model = { modelBytes: 3500 * MIB, facts: { ...QWEN, contextLength: 262_144 } };

  it('offers every step up to the model’s own length on a PC with room, and stops where the fit says none on a small one', () => {
    const roomy = offeredContexts({
      ...model,
      current: 8192,
      gpuTotalMb: 24_576,
      ramTotalMb: 65_536,
    });
    // the KV cache is 1/32 MiB a token: 128k needs 8.1 GiB (partial here), 256k 12 GiB (none here)
    const small = offeredContexts({ ...model, current: 8192, gpuTotalMb: 8192, ramTotalMb: 8192 });

    expect(roomy).toEqual([4096, 8192, 16_384, 32_768, 65_536, 131_072, 262_144]);
    expect(small).toEqual([4096, 8192, 16_384, 32_768, 65_536, 131_072]);
  });

  it('keeps the smallest step and the one in force when nothing fits, and caps a model with no known length at 32k', () => {
    const none = offeredContexts({ ...model, current: 16_384, gpuTotalMb: 4096, ramTotalMb: 1024 });
    const unknown = offeredContexts({
      modelBytes: 3500 * MIB,
      current: 8192,
      gpuTotalMb: 24_576,
      ramTotalMb: 65_536,
    });

    expect(none).toEqual([4096, 16_384]);
    expect(unknown).toEqual([4096, 8192, 16_384, 32_768]);
  });
});
