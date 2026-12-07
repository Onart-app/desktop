import { describe, expect, it } from 'vitest';

import { cardSettings } from './settings-lines.ts';

const VOCAB = { samplers: ['euler', 'dpmpp_2m', 'er_sde'], schedulers: ['simple', 'beta'] };
/** A catalog name as the studio writes it: folders joined by a backslash. */
const FILE = String.raw`hf\owner\ink\ink_turbo.safetensors`;

const values = (readme: string, file = FILE) => {
  const settings = cardSettings(readme, file, VOCAB);
  return Object.fromEntries(
    (Object.entries(settings) as [string, { value: unknown }][]).map(([key, found]) => [
      key,
      found.value,
    ]),
  );
};

describe('cardSettings', () => {
  it.each([
    ['a key-value line', 'Strength: 0.8\nSteps: 8\nCFG: 1.0', { strength: 0.8, steps: 8, cfg: 1 }],
    [
      'a table row, its cells joined as the plain text writes them',
      'LoRA strength · 0.7 · At 0.8 or lower, boxes go empty\nSteps · 25',
      { strength: 0.7, steps: 25 },
    ],
    ['a table row with pipes', '| CFG | 3.5 |', { cfg: 3.5 }],
    [
      'a sentence',
      'Use it with strength 0.7, 30 steps and a CFG of 4 for the best look.',
      { strength: 0.7, steps: 30, cfg: 4 },
    ],
    ['steps said before the word', 'Made for 8-step sampling. CFG 1', { steps: 8, cfg: 1 }],
    ['a range, whose middle is taken', 'Suggested LoRA scale: 0.6–0.8', { strength: 0.7 }],
    [
      'a sampler and a scheduler the model lists, spelled its way',
      'Sampler: Euler, scheduler: Simple',
      { sampler: 'euler', scheduler: 'simple' },
    ],
    ['a size to generate at', 'Recommended resolution: 1024x768', { longSide: 1024 }],
  ])('reads %s', (_form, readme, expected) => {
    expect(values(readme)).toEqual(expected);
  });

  it('keeps the line that states a value', () => {
    expect(cardSettings('Intro\n- **Steps**: 6', FILE, VOCAB).steps).toEqual({
      value: 6,
      line: 'Steps: 6',
    });
  });

  it('takes nothing from a training record, a condition, a sampler the model lacks or a bare resolution', () => {
    const readme = [
      'Trained for 3000 steps at strength 1.0, learning rate 1e-4.',
      'Training resolution: 1024',
      'Resolution: 1024',
      'When using the base model, use 25 steps.',
      'Sampler: heun',
      'Step 1: download the file',
    ].join('\n');

    expect(values(readme)).toEqual({});
  });

  it('takes a line tied to this file, and not one tied to another file of the repo', () => {
    const readme = [
      '`ink_base.safetensors`: use 25 steps',
      '`ink_turbo.safetensors`: use 8 steps',
      'Strength 0.9 for ink_base.safetensors',
    ].join('\n');

    expect(values(readme)).toEqual({ steps: 8 });
  });

  it('reads a paragraph the markdown joined into one line, sentence by sentence', () => {
    const joined =
      'Dark ink-wash style. Strength: 0.5 Steps: 12, CFG 3 Sampler: euler, scheduler: simple. Trained for 3000 steps.';

    expect(values(joined)).toEqual({
      strength: 0.5,
      steps: 12,
      cfg: 3,
      sampler: 'euler',
      scheduler: 'simple',
    });
  });
});
