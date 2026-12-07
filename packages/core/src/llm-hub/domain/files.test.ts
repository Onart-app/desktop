import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { classifyGguf, installPlan, quantLabelOf } from './files.ts';

const SHA = 'a'.repeat(64);
const sib = (path: string, bytes = 1000, sha256: string | null = SHA) => ({
  path,
  bytes,
  ...(sha256 === null ? {} : { sha256 }),
});

describe('quantLabelOf', () => {
  it('reads the quant of a model file and of a projector file, whatever the name around it', () => {
    const rows: [string, boolean, string][] = [
      ['Qwen3.5-4B-Q6_K.gguf', false, 'Q6_K'],
      ['gemma-4-E4B-it-Q4_K_M.gguf', false, 'Q4_K_M'],
      ['Qwen3.5-4B-UD-Q4_K_XL.gguf', false, 'UD-Q4_K_XL'],
      ['Qwen3.5-4B-ud-q4_k_xl.gguf', false, 'UD-Q4_K_XL'],
      ['Qwen_Qwen3-4B-IQ4_XS.gguf', false, 'IQ4_XS'],
      ['model-BF16.gguf', false, 'BF16'],
      ['Qwen3.5-4B-MXFP4_MOE.gguf', false, 'MXFP4_MOE'],
      ['weird-name.gguf', false, 'weird-name'],
      ['x/BF16/Qwen-BF16-00001-of-00003.gguf', false, 'BF16'],
      ['mmproj-F16.gguf', true, 'F16'],
      ['gemma-4-E4B-it-BF16-mmproj.gguf', true, 'BF16'],
      ['mmproj-model-f16.gguf', true, 'F16'],
      ['mmproj.gguf', true, 'mmproj'],
    ];
    for (const [path, projector, label] of rows) {
      expect(quantLabelOf(path, projector), path).toBe(label);
    }
  });
});

describe('classifyGguf', () => {
  it('sorts quants and projectors and keeps the repo’s order', () => {
    const { models, projectors } = classifyGguf([
      sib('README.md'),
      sib('M-Q8_0.gguf', 8),
      sib('mmproj-F16.gguf', 1),
      sib('M-Q4_K_M.gguf', 4),
      sib('M-BF16-mmproj.gguf', 2),
    ]);
    expect(models.map((one) => [one.label, one.bytes, one.role])).toEqual([
      ['Q8_0', 8, 'model'],
      ['Q4_K_M', 4, 'model'],
    ]);
    expect(projectors.map((one) => [one.label, one.role])).toEqual([
      ['F16', 'projector'],
      ['BF16', 'projector'],
    ]);
  });

  it('drops draft heads, their folder, importance matrices, hidden and incomplete files', () => {
    const { models, projectors } = classifyGguf([
      sib('mtp-Q4_K_M.gguf'),
      sib('MTP/Q4_K_M.gguf'),
      sib('eagle3-Q4.gguf'),
      sib('M-imatrix.gguf'),
      sib('imatrix_unsloth.gguf'),
      sib('.cache/M-Q4_K_M.gguf'),
      sib('nosize-Q4_K_M.gguf', 0),
      sib('nohash-Q4_K_M.gguf', 5, null),
      sib('badhash-Q4_K_M.gguf', 5, 'XYZ'),
      sib('frac-Q4_K_M.gguf', 1.5),
      sib('ok-Q4_K_M.gguf'),
    ]);
    expect(models.map((one) => one.path)).toEqual(['ok-Q4_K_M.gguf']);
    expect(projectors).toEqual([]);
  });

  it('makes one quant of the parts of a split file, and marks it when a part is not offered', () => {
    const { models } = classifyGguf([
      sib('big-Q4_K_M-00002-of-00002.gguf', 7),
      sib('big-Q4_K_M-00001-of-00002.gguf', 5),
      sib('lost-Q4_K_M-00001-of-00003.gguf'),
      sib('lost-Q4_K_M-00003-of-00003.gguf'),
      sib('small-Q4_K_M.gguf'),
    ]);
    expect(
      models.map((one) => [one.path, one.bytes, one.split, one.parts?.map((part) => part.bytes)]),
    ).toEqual([
      ['big-Q4_K_M-00001-of-00002.gguf', 12, undefined, [5, 7]],
      ['lost-Q4_K_M-00001-of-00003.gguf', 2000, true, undefined],
      ['small-Q4_K_M.gguf', 1000, undefined, undefined],
    ]);
  });
});

describe('installPlan', () => {
  it('saves under llm/hf/<owner>/<repo>, keeps a folder of the repo and names the installed id', () => {
    expect(installPlan('unsloth/Qwen3.5-4B-GGUF', 'Qwen3.5-4B-Q6_K.gguf')).toEqual({
      folder: 'llm/hf/unsloth/Qwen3.5-4B-GGUF',
      name: 'Qwen3.5-4B-Q6_K.gguf',
      id: 'hf/unsloth/Qwen3.5-4B-GGUF/Qwen3.5-4B-Q6_K.gguf',
      dir: 'hf/unsloth/Qwen3.5-4B-GGUF',
    });
    expect(installPlan('a/b', 'Q4_K_M/model.gguf')).toMatchObject({
      folder: 'llm/hf/a/b/Q4_K_M',
      id: 'hf/a/b/Q4_K_M/model.gguf',
    });
  });

  it('refuses a file that is no .gguf', () => {
    expect(() => installPlan('a/b', 'model.safetensors')).toThrow(AppError);
  });
});
