import { describe, expect, it } from 'vitest';

import {
  baseName,
  folderOf,
  isProjectorFile,
  isSplitFile,
  pairProjector,
  projectorRank,
  quantOf,
  repoModelName,
  stemOf,
} from './files.ts';

describe('file names', () => {
  it('tells the base name and the folder of an id', () => {
    expect(baseName('hf/unsloth/x/y.gguf')).toBe('y.gguf');
    expect(baseName('E:\\models\\llm\\y.gguf')).toBe('y.gguf');
    expect(baseName('y.gguf')).toBe('y.gguf');
    expect(folderOf('hf/unsloth/x/y.gguf')).toBe('hf/unsloth/x');
    expect(folderOf('y.gguf')).toBe('');
  });

  it.each([
    ['mmproj-F16.gguf', true],
    ['Qwen3.5-4B-BF16-mmproj.gguf', true],
    ['hf/a/b/MMPROJ-Q8_0.gguf', true],
    ['Qwen3.5-4B-Q6_K.gguf', false],
  ])('detects the projector %s: %s', (path, expected) => {
    expect(isProjectorFile(path)).toBe(expected);
  });

  it('detects a split file', () => {
    expect(isSplitFile('Big-Q4_K_M-00001-of-00003.gguf')).toBe(true);
    expect(isSplitFile('Big-Q4_K_M.gguf')).toBe(false);
  });

  it('reads the quant of a file path, and none from a name that has none', () => {
    const rows: [string, string][] = [
      ['Qwen3.5-4B-Q6_K.gguf', 'Q6_K'],
      ['gemma-4-E4B-it-Q4_K_M.gguf', 'Q4_K_M'],
      ['gemma-4-E4B-it-UD-Q4_K_XL.gguf', 'UD-Q4_K_XL'],
      ['hf/unsloth/r/Qwen3.5-9B-IQ4_XS.gguf', 'IQ4_XS'],
      ['Model-BF16.gguf', 'BF16'],
      ['Model-F16.gguf', 'F16'],
      ['Model-TQ1_0.gguf', 'TQ1_0'],
      ['Model-MXFP4_MOE.gguf', 'MXFP4_MOE'],
      ['plain.gguf', ''],
      ['Ministral-3-8B.gguf', ''],
    ];
    for (const [path, quant] of rows) {
      expect(quantOf(path), path).toBe(quant);
    }
  });

  it('names a model by its stem and a repo without its owner and the GGUF suffix', () => {
    expect(stemOf('hf/a/Qwen3.5-4B-Q6_K.gguf')).toBe('Qwen3.5-4B-Q6_K');
    expect(repoModelName('unsloth/Qwen3.5-4B-GGUF')).toBe('Qwen3.5-4B');
    expect(repoModelName('mistralai/Ministral-3-8B-Instruct-2512-GGUF')).toBe(
      'Ministral-3-8B-Instruct-2512',
    );
    expect(repoModelName('owner/plain')).toBe('plain');
  });
});

describe('pairProjector', () => {
  const model = { id: 'hf/unsloth/r/model-Q4_K_M.gguf' };
  const f16 = { id: 'hf/unsloth/r/mmproj-F16.gguf', sha256: 'a' };
  const bf16 = { id: 'hf/unsloth/r/mmproj-BF16.gguf', sha256: 'b' };
  const q8 = { id: 'hf/unsloth/r/mmproj-Q8_0.gguf', sha256: 'c' };
  const elsewhere = { id: 'other/mmproj-F16.gguf', sha256: 'd' };

  it('ranks F16 before BF16, Q8_0 and F32', () => {
    expect(
      ['mmproj-F32.gguf', 'mmproj-Q8_0.gguf', 'mmproj-BF16.gguf', 'mmproj-F16.gguf'].map(
        projectorRank,
      ),
    ).toEqual([3, 2, 1, 0]);
    expect(projectorRank('mmproj-weird.gguf')).toBe(4);
  });

  it('takes the projector the origin recorded, wherever it lies', () => {
    expect(pairProjector(model, [f16, bf16, elsewhere], 'd')).toBe(elsewhere);
  });

  it('takes the best projector of the same folder when the origin names none or it is gone', () => {
    expect(pairProjector(model, [q8, bf16, f16, elsewhere])).toBe(f16);
    expect(pairProjector(model, [q8, bf16])).toBe(bf16);
    expect(pairProjector(model, [q8, elsewhere], 'zz')).toBe(q8);
  });

  it('takes the projector picked by name before the recorded one and the default, the one beside the model first, and ignores a pick that is gone', () => {
    expect(pairProjector(model, [f16, bf16, q8], 'a', 'mmproj-Q8_0.gguf')).toBe(q8);
    expect(pairProjector(model, [elsewhere, f16], undefined, 'MMPROJ-F16.gguf')).toBe(f16);
    expect(pairProjector(model, [bf16, elsewhere], undefined, 'mmproj-F16.gguf')).toBe(elsewhere);
    expect(pairProjector(model, [f16, bf16], undefined, 'mmproj-F32.gguf')).toBe(f16);
  });

  it('pairs the hand-placed Qwen with the projector beside it, and a text-only model with none', () => {
    const qwen = { id: 'Qwen3.5-4B-Q6_K.gguf' };
    expect(pairProjector(qwen, [{ id: 'mmproj-F16.gguf' }, elsewhere])).toEqual({
      id: 'mmproj-F16.gguf',
    });
    expect(pairProjector(model, [elsewhere])).toBeUndefined();
    const none: { id: string }[] = [];
    expect(pairProjector(model, none)).toBeUndefined();
  });
});
