/*
 * The one hard requirement of a LoRA is its trigger words, so code checks them after the model answered, like
 * `guardNegative` does for the negative. A 4B model forgets; this does not.
 * Known limit: when an edit asks to drop the style, the guard puts the words back: the user removes the LoRA from the
 * draft instead.
 */

/** Lower case, every run of non-letters and non-digits a single space: so `Dark-Brush, style!` matches `dark brush style`. */
const flat = (text: string): string =>
  ` ${text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

/** Scripts written without spaces between words: a phrase in them is found as a substring. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

const present = (have: string, key: string): boolean =>
  UNSPACED.test(key)
    ? have.replaceAll(' ', '').includes(key.replaceAll(' ', ''))
    : have.includes(key);

/**
 * `positive` with the trigger words it lacks put in front as `"w1, w2, "`. A word counts as present when its flattened
 * form is a whole phrase of the flattened prompt (case and punctuation do not matter; a phrase in Chinese, Japanese or
 * Korean, which put no spaces between words, only has to occur). Each word is added once.
 * Nothing missing: the same string.
 */
export function guardTriggers(positive: string, triggerWords: readonly string[]): string {
  const have = flat(positive);
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const word of triggerWords) {
    const key = flat(word);
    if (key.trim() === '' || seen.has(key)) {
      continue;
    }
    seen.add(key);
    if (!present(have, key)) {
      missing.push(word.trim());
    }
  }
  return missing.length === 0 ? positive : `${missing.join(', ')}, ${positive}`;
}
