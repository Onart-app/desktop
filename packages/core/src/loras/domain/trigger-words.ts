import { splitTriggerWords } from '@onart/contracts';

/** Header metadata keys that may hold a trigger phrase, in order of trust. */
const TRIGGER_KEYS = ['modelspec.trigger_phrase', 'trigger_word', 'trigger_words'] as const;

/**
 * The trigger words a file declares itself: the first of `modelspec.trigger_phrase`,
 * `trigger_word`, `trigger_words` in its header metadata that holds a word. Most files carry
 * none, and `ss_tag_frequency` is a tag histogram, not a trigger, so it is not read.
 */
export function triggerWordsFromMetadata(metadata: Readonly<Record<string, string>>): string[] {
  for (const key of TRIGGER_KEYS) {
    const found = metadata[key];
    const words = found === undefined ? [] : splitTriggerWords(found);
    if (words.length > 0) {
      return words;
    }
  }
  return [];
}

/** The header metadata keys that describe how to use a file, in the order they are joined. */
const NOTE_KEYS = ['modelspec.description', 'modelspec.usage_hint'] as const;

/** The most characters of a file's own notes the prompt helper reads. */
const NOTES_MAX = 600;

/**
 * What a file's header says about using it: `modelspec.description`, then `modelspec.usage_hint`, whitespace collapsed,
 * joined by a space and cut to 600 characters. `undefined` when the header has neither.
 */
export function headerNotes(metadata: Readonly<Record<string, string>>): string | undefined {
  const text = NOTE_KEYS.map((key) => (metadata[key] ?? '').replaceAll(/\s+/g, ' ').trim())
    .filter((part) => part !== '')
    .join(' ');
  return text === '' ? undefined : text.slice(0, NOTES_MAX).trimEnd();
}

/** The header metadata keys that name the base model, in order of trust (`modelspec.architecture` is the standard's, `ss_base_model_version` kohya's). */
const BASE_KEYS = ['modelspec.architecture', 'ss_base_model_version'] as const;

/** The base model a file's header names: the first of `modelspec.architecture`, `ss_base_model_version` that is not blank; `undefined` when none. */
export function baseModelOf(metadata: Readonly<Record<string, string>>): string | undefined {
  for (const key of BASE_KEYS) {
    const found = metadata[key]?.trim();
    if (found !== undefined && found !== '') {
      return found;
    }
  }
  return undefined;
}
