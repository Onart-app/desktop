import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { wordsOf, wordsSource, wordsText, wordsToSave } from './words-view.ts';

import type { LoraEntry } from '@onart/contracts';

const entry = (over: Partial<LoraEntry> = {}): LoraEntry => ({
  name: 'styles/ink.safetensors',
  sha256: null,
  sizeBytes: 120 * 1024 ** 2,
  modifiedAt: '2026-10-17T10:00:00.000Z',
  path: { win: 'E:\\x', wsl: '/mnt/e/x' },
  compatibility: 'compatible',
  triggerWords: ['ink'],
  label: 'ink',
  triggerSource: 'file',
  ...over,
});

describe('wordsSource', () => {
  it('says where the words came from, and nothing for a file that has none', () => {
    const { wordsSource: from } = w().web.entities.lora;
    expect(wordsSource(entry())).toBe(from.file);
    expect(wordsSource(entry({ triggerSource: 'user' }))).toBe(from.user);
    expect(wordsSource(entry({ triggerSource: 'card' }))).toBe(from.card);
    expect(wordsSource(entry({ triggerSource: null, triggerWords: [] }))).toBeNull();
  });
});

describe('trigger words', () => {
  it('joins and splits at commas, trimming and dropping the empty', () => {
    expect(wordsText(['a', 'b c'])).toBe('a, b c');
    expect(wordsOf(' a ,, b c ,')).toEqual(['a', 'b c']);
    expect(wordsOf('')).toEqual([]);
  });

  it('saves only a change', () => {
    const one = entry({ triggerWords: ['a', 'b'] });
    expect(wordsToSave(one, 'a,b')).toBeNull();
    expect(wordsToSave(one, ' a , b ')).toBeNull();
    expect(wordsToSave(one, 'a, b, c')).toEqual(['a', 'b', 'c']);
    expect(wordsToSave(one, 'b, a')).toEqual(['b', 'a']);
  });

  it('forgets the user’s own words on an empty field, and has nothing to forget otherwise', () => {
    expect(wordsToSave(entry({ triggerSource: 'user' }), '')).toEqual([]);
    expect(wordsToSave(entry({ triggerSource: 'card' }), '')).toBeNull();
    expect(wordsToSave(entry({ triggerSource: null, triggerWords: [] }), '')).toBeNull();
  });
});
