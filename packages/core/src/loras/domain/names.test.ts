import { describe, expect, it } from 'vitest';

import { findLoraName, normalizeLoraName } from './names.ts';
import { triggerWordsFromMetadata } from './trigger-words.ts';

describe('findLoraName', () => {
  const names = ['style\\Ink.safetensors', 'plain.safetensors'];

  it.each([
    ['style\\Ink.safetensors', 'style\\Ink.safetensors'],
    ['style/Ink.safetensors', 'style\\Ink.safetensors'],
    ['STYLE/ink.SAFETENSORS', 'style\\Ink.safetensors'],
    ['style/ink', 'style\\Ink.safetensors'],
    [' plain ', 'plain.safetensors'],
  ])('finds %s', (typed, found) => {
    expect(findLoraName(names, typed)).toBe(found);
  });

  it('finds nothing for an unknown name', () => {
    expect(findLoraName(names, 'ink')).toBeUndefined();
    expect(normalizeLoraName(' a/b ')).toBe('a\\b');
  });
});

describe('trigger words', () => {
  it('reads the first metadata key that holds a word, split at commas', () => {
    expect(
      triggerWordsFromMetadata({
        trigger_word: 'ohwx, ohwx , style',
        'modelspec.trigger_phrase': ' ',
      }),
    ).toEqual(['ohwx', 'style']);
    expect(
      triggerWordsFromMetadata({ 'modelspec.trigger_phrase': 'first', trigger_word: 'second' }),
    ).toEqual(['first']);
    expect(triggerWordsFromMetadata({ ss_tag_frequency: '{}' })).toEqual([]);
  });
});
