import { describe, expect, it } from 'vitest';

import { ggufBytes, modelHeader, projectorHeader } from '../testing/index.ts';
import { readGgufHeader, readGgufTensors } from './gguf.ts';

describe('readGgufHeader', () => {
  it('reads the facts of a text model', () => {
    const header = readGgufHeader(
      modelHeader({
        architecture: 'qwen35',
        name: 'Qwen3.5 4B',
        blocks: 32,
        contextLength: 262_144,
        embedding: 2560,
        heads: 16,
        headsKv: 4,
        keyLength: 256,
        valueLength: 256,
        fullAttentionInterval: 4,
        fileType: 18,
      }),
    );
    expect(header).toEqual({
      complete: true,
      facts: {
        architecture: 'qwen35',
        name: 'Qwen3.5 4B',
        fileType: 18,
        blockCount: 32,
        contextLength: 262_144,
        embeddingLength: 2560,
        headCount: 16,
        headCountKv: 4,
        keyLength: 256,
        valueLength: 256,
        fullAttentionInterval: 4,
      },
    });
  });

  it('keeps per-layer head counts as an array', () => {
    const header = readGgufHeader(
      modelHeader({ architecture: 'gemma4', headsKv: [4, 4, 0, 4], heads: 8 }),
    );
    expect(header).toMatchObject({ complete: true, facts: { headCountKv: [4, 4, 0, 4] } });
  });

  it('finds the architecture-prefixed keys even when the architecture pair comes last', () => {
    const header = readGgufHeader(
      ggufBytes([
        ['llama.block_count', { u32: 32 }],
        ['general.architecture', { str: 'llama' }],
      ]),
    );
    expect(header).toEqual({
      complete: true,
      facts: { architecture: 'llama', blockCount: 32 },
    });
  });

  it('reads the optional names, licence and size label', () => {
    const header = readGgufHeader(
      ggufBytes([
        ['general.architecture', { str: 'mistral3' }],
        ['general.size_label', { str: '8B' }],
        ['general.license', { str: 'apache-2.0' }],
        ['mistral3.attention.sliding_window', { u32: 4096 }],
      ]),
    );
    expect(header).toEqual({
      complete: true,
      facts: {
        architecture: 'mistral3',
        sizeLabel: '8B',
        license: 'apache-2.0',
        slidingWindow: 4096,
      },
    });
  });

  it('stops at the first tokenizer key and never reads what follows', () => {
    const bytes = modelHeader({ architecture: 'qwen35', tokenizer: true });
    // cut inside the tokenizer's token list: the header is still complete, the facts before it are all there
    const cut = bytes.subarray(0, bytes.byteLength - 5);
    const header = readGgufHeader(cut);
    expect(header).toMatchObject({
      complete: true,
      facts: { architecture: 'qwen35', blockCount: 32 },
    });
  });

  it('skips arrays and strings of keys it does not keep', () => {
    const header = readGgufHeader(
      ggufBytes([
        ['general.architecture', { str: 'qwen35' }],
        ['general.tags', { strs: ['text-generation', 'chat'] }],
        ['qwen35.rope.dimension_sections', { u32s: [11, 11, 10, 0] }],
        ['qwen35.block_count', { u32: 24 }],
      ]),
    );
    expect(header).toEqual({
      complete: true,
      facts: { architecture: 'qwen35', blockCount: 24 },
    });
  });

  it('reads a projector: the clip keys, no tokenizer', () => {
    expect(readGgufHeader(projectorHeader())).toEqual({
      complete: true,
      facts: {
        architecture: 'clip',
        projector: { hasVisionEncoder: true, type: 'qwen3vl_merger' },
      },
    });
    expect(readGgufHeader(projectorHeader(false, 'mlp'))).toMatchObject({
      facts: { projector: { hasVisionEncoder: false, type: 'mlp' } },
    });
  });

  it('says the header is incomplete when the bytes end before the pairs do', () => {
    const bytes = modelHeader({ architecture: 'qwen35' });
    for (const size of [8, 24, 30, bytes.byteLength - 1]) {
      expect(readGgufHeader(bytes.subarray(0, size))).toEqual({ complete: false });
    }
    // and complete once all bytes are there
    expect(readGgufHeader(bytes)).toMatchObject({ complete: true });
  });

  it('is incomplete, not broken, when the cut falls inside a string value', () => {
    const bytes = ggufBytes([['general.name', { str: 'a long model name' }]]);
    expect(readGgufHeader(bytes.subarray(0, bytes.byteLength - 3))).toEqual({ complete: false });
  });

  it('calls a bad magic, a version below 2 and an absurd pair count broken, and a version above 3 newer', () => {
    const good = modelHeader({ architecture: 'qwen35' });
    const badMagic = Uint8Array.from(good);
    badMagic[0] = 0x58;
    expect(readGgufHeader(badMagic)).toEqual({ broken: true });
    expect(readGgufHeader(modelHeader({ architecture: 'qwen35' }, { version: 1 }))).toEqual({
      broken: true,
    });
    expect(readGgufHeader(modelHeader({ architecture: 'qwen35' }, { version: 4 }))).toEqual({
      newerVersion: true,
    });
    expect(
      readGgufHeader(modelHeader({ architecture: 'qwen35' }, { pairCount: 5_000_000 })),
    ).toEqual({
      broken: true,
    });
  });

  it('calls a file too short to hold the magic, and a text file, broken', () => {
    expect(readGgufHeader(new Uint8Array())).toEqual({ broken: true });
    expect(readGgufHeader(new Uint8Array([0x47, 0x47]))).toEqual({ broken: true });
    expect(readGgufHeader(new TextEncoder().encode('<html>not a model</html>'))).toEqual({
      broken: true,
    });
  });

  it('calls a pair of an unknown value type broken', () => {
    const bytes = ggufBytes([['general.architecture', { str: 'qwen35' }]]);
    // the value type of the one pair sits right after its key: 24 header bytes + 8 length + key
    const typeAt = 24 + 8 + 'general.architecture'.length;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    view.setUint32(typeAt, 99, true);
    expect(readGgufHeader(bytes)).toEqual({ broken: true });
  });

  it('reads a header whose bytes start inside a larger buffer', () => {
    const inner = modelHeader({ architecture: 'qwen35' });
    const padded = new Uint8Array(inner.byteLength + 16);
    padded.set(inner, 8);
    expect(readGgufHeader(padded.subarray(8, 8 + inner.byteLength))).toMatchObject({
      complete: true,
      facts: { architecture: 'qwen35' },
    });
  });
});

describe('readGgufTensors', () => {
  const pairs = [['general.architecture', { str: 'flux' }]] as const;
  const tensors = [
    { name: 'double_blocks.0.img_attn.qkv.weight', dims: [3072, 9216] },
    { name: 'img_in.bias', dims: [3072] },
  ];

  it('reads the names and the dimensions in the order a safetensors header gives them, with no weight in the file', () => {
    expect(readGgufTensors(ggufBytes(pairs, { tensors }))).toEqual({
      complete: true,
      architecture: 'flux',
      tensors: [
        { key: 'double_blocks.0.img_attn.qkv.weight', shape: [9216, 3072] },
        { key: 'img_in.bias', shape: [3072] },
      ],
    });
  });

  it('goes through a tokenizer’s pairs to the tensors, and asks for more bytes when the infos are cut', () => {
    const withTokens = ggufBytes([...pairs, ['tokenizer.ggml.model', { str: 'llama' }]], {
      tensors,
    });
    expect(readGgufTensors(withTokens)).toMatchObject({ complete: true });
    expect(readGgufTensors(withTokens.subarray(0, withTokens.byteLength - 5))).toEqual({
      complete: false,
    });
  });
});
