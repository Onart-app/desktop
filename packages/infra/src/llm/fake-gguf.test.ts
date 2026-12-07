import { describe, expect, it } from 'vitest';

import { makeFakeGguf } from './fake-gguf.ts';

const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');

describe('makeFakeGguf', () => {
  it('writes magic, version 3, no tensors and the facts as pairs ending in the tokenizer key', () => {
    const bytes = makeFakeGguf({
      architecture: 'gemma4',
      name: 'Gemma 4 E4B',
      blockCount: 42,
      contextLength: 131_072,
      headCountKv: [2, 2, 8],
    });
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);

    expect(text(bytes.subarray(0, 4))).toBe('GGUF');
    expect(view.getUint32(4, true)).toBe(3);
    expect(view.getBigUint64(8, true)).toBe(0n);
    expect(view.getBigUint64(16, true)).toBe(6n); // architecture, name, 3 facts, tokenizer
    expect(text(bytes)).toContain('gemma4.attention.head_count_kv');
    expect(text(bytes).indexOf('general.architecture')).toBeLessThan(
      text(bytes).indexOf('tokenizer.ggml.model'),
    );
  });

  it('can be a projector, padded, cut short or broken', () => {
    const projector = makeFakeGguf({
      architecture: 'clip',
      projector: { hasVisionEncoder: true, type: 'qwen3vl_merger' },
    });
    expect(text(projector)).toContain('clip.has_vision_encoder');
    expect(text(projector)).toContain('qwen3vl_merger');

    expect(makeFakeGguf({ padTo: 1000 })).toHaveLength(1000);
    expect(makeFakeGguf({ cutAt: 30 })).toHaveLength(30);
    expect(text(makeFakeGguf({ magic: 'GGUX' }).subarray(0, 4))).toBe('GGUX');
  });
});
