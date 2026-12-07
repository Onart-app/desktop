import { describe, expect, it } from 'vitest';

import { loraEntry } from '../../testing/params-studio.ts';
import { cutAtWord, triggerFolders } from './lora-triggers.ts';

describe('triggerFolders', () => {
  const entries = [
    loraEntry('a.safetensors', {
      label: 'alpha',
      triggerWords: ['a1', 'a2'],
      triggerSource: 'card',
    }),
    loraEntry('b.safetensors', { label: 'beta' }),
    loraEntry('c.safetensors', { label: 'gamma', triggerWords: ['g'], triggerSource: 'user' }),
  ];

  it("follows the draft's order, not the catalog's, and skips LoRAs without words", () => {
    const folders = triggerFolders(
      [
        { name: 'c.safetensors', strength: 1 },
        { name: 'b.safetensors', strength: 1 },
        { name: 'a.safetensors', strength: 0.5 },
      ],
      entries,
    );
    expect(folders).toEqual([
      { name: 'c.safetensors', label: 'gamma', words: ['g'] },
      { name: 'a.safetensors', label: 'alpha', words: ['a1', 'a2'] },
    ]);
  });

  it('skips a LoRA the catalog does not list, and has none before the catalog arrives', () => {
    const draft = [{ name: 'gone.safetensors', strength: 1 }];
    expect(triggerFolders(draft, entries)).toEqual([]);
    expect(triggerFolders([{ name: 'a.safetensors', strength: 1 }], undefined)).toEqual([]);
    expect(triggerFolders([], entries)).toEqual([]);
  });

  it('cuts the label at a word to 24 characters, with no ellipsis', () => {
    const long = loraEntry('long.safetensors', {
      label: 'ultra-realistic-portrait-lighting',
      triggerWords: ['w'],
    });
    const [folder] = triggerFolders([{ name: 'long.safetensors', strength: 1 }], [long]);
    expect(folder?.label).toBe('ultra-realistic-portrait');
    expect(folder?.label.length).toBeLessThanOrEqual(24);
  });
});

describe('cutAtWord', () => {
  it('leaves a text that fits as it is', () => {
    expect(cutAtWord('pencil sketch', 24)).toBe('pencil sketch');
    expect(cutAtWord('x'.repeat(24), 24)).toBe('x'.repeat(24));
  });

  it('cuts at the last word break in range, and hard when there is none', () => {
    expect(cutAtWord('one two three four five six', 15)).toBe('one two three');
    expect(cutAtWord('one two three four', 13)).toBe('one two three');
    expect(cutAtWord('x'.repeat(30), 24)).toBe('x'.repeat(24));
  });
});
