import { w } from '../../shared/i18n/index.ts';

import type { LoraEntry, LoraTriggerSource } from '@onart/contracts';

/** Where an installed file's trigger words came from («свої», «з картки», «з файлу», «з опису», «з прикладів»), or null when it has none. */
export const wordsSource = (entry: LoraEntry): string | null => {
  const words: Readonly<Record<LoraTriggerSource, string>> = w().web.entities.lora.wordsSource;
  return entry.triggerSource === null ? null : words[entry.triggerSource];
};

/** The words as the field shows them. */
export const wordsText = (words: readonly string[]): string => words.join(', ');

/** The words a typed text means: split at commas, trimmed, the empty ones dropped. */
export const wordsOf = (text: string): string[] =>
  text
    .split(',')
    .map((word) => word.trim())
    .filter((word) => word !== '');

/**
 * What a blur or Enter sends for `text`, or null when nothing changes: the same words, or an emptied field on a file whose words
 * are not the user's own (nothing to forget).
 */
export function wordsToSave(entry: LoraEntry, text: string): string[] | null {
  const words = wordsOf(text);
  if (words.join('\u0000') === entry.triggerWords.join('\u0000')) {
    return null;
  }
  return words.length === 0 && entry.triggerSource !== 'user' ? null : words;
}
