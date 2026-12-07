import { describe, expect, it } from 'vitest';

import { fileStem, loraLabel } from './label.ts';

describe('fileStem', () => {
  it.each([
    ['plain.safetensors', 'plain'],
    ['sub\\ink.safetensors', 'ink'],
    ['hf\\owner\\repo\\a.b.safetensors', 'a.b'],
    ['.safetensors', '.safetensors'],
  ])('%s is %s', (name, stem) => {
    expect(fileStem(name)).toBe(stem);
  });
});

describe('loraLabel', () => {
  it.each([
    [{ name: 'sub\\ink.safetensors', repoFiles: 0 }, 'ink'],
    [{ name: 'hf\\o\\Repo\\x.safetensors', originLabel: 'Repo', repoFiles: 1 }, 'Repo'],
    [{ name: 'hf\\o\\Repo\\x.safetensors', originLabel: 'Repo', repoFiles: 2 }, 'Repo / x'],
  ])('%j is %s', (input, label) => {
    expect(loraLabel(input)).toBe(label);
  });
});
