import { describe, expect, it } from 'vitest';

import { autoName, textKey } from './text.ts';

describe('autoName', () => {
  it.each([
    ['a red fox in the snow', 'red fox snow'],
    ['Portrait of a woman in a fur coat, soft light', 'Portrait woman fur'],
    ['blurry, low quality, jpeg artifacts', 'blurry low quality'],
    ['Жінка у хутровому пальті на снігу', 'Жінка хутровому пальті'],
    ['1990 film still', 'film still'],
    ['(masterpiece:1.2), high-quality photo', 'masterpiece high-quality'],
  ])('names %j as %j', (text, name) => {
    expect(autoName(text, 'Prompt')).toBe(name);
  });

  it('cuts at a word, never an ellipsis, and stays within 24 characters', () => {
    const name = autoName('extraordinarily photogenic bicycle mechanic', 'x');
    expect(name).toBe('extraordinarily');
    expect(autoName('cinematic photograph lighthouse', 'x')).toBe('cinematic photograph');
    for (const text of [
      'abcdefghij klmnopqrst uvwxyzabcd',
      'a short one',
      'supercalifragilisticexpialidocious',
    ]) {
      const named = autoName(text, 'x');
      expect(Array.from(named).length).toBeLessThanOrEqual(24);
      expect(named).not.toMatch(/[…]|\.\.\./);
    }
  });

  it('cuts a first word longer than 24 characters by characters', () => {
    expect(autoName('supercalifragilisticexpialidocious fox', 'x')).toBe(
      'supercalifragilisticexpi',
    );
  });

  it('falls back to all words when only filler is there, and to the fallback with no word', () => {
    expect(autoName('the of and', 'x')).toBe('the of and');
    expect(autoName('12 34', 'x')).toBe('12 34');
    expect(autoName('!!! ... ???', 'Prompt')).toBe('Prompt');
  });
});

describe('textKey', () => {
  it('ignores letter case, runs of whitespace and the edges', () => {
    expect(textKey('  A Red\n\tFox ')).toBe(textKey('a red fox'));
    expect(textKey('Crème  À BRÛLÉE')).toBe(textKey('crème à brûlée'));
    expect(textKey('a red fox')).not.toBe(textKey('a red fox,'));
  });
});
