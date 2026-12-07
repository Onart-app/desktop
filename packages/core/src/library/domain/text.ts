import { textKey } from '@onart/contracts';

/** The longest automatic preset name (the contract's `PRESET_NAME_MAX`). */
const NAME_MAX = 24;
/** How many meaningful words an automatic name takes at most. */
const NAME_WORDS = 3;

/** A word: letters and digits of any script, joined inside by `'`, `’` or `-`. */
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const NUMBER_ONLY = /^\p{N}+$/u;

/** Filler words that say nothing in a chip's name (English and Ukrainian). */
const FILLER = new Set(
  (
    'a an the of in on at to for from with and or but by as is are be it its this that these those ' +
    'into onto over under near very ' +
    'і й та а але у в на з із зі до по за від для при про як що це той ця ці його її їх'
  ).split(' '),
);

/** The key two saved texts are compared by (contracts: the SPA compares them the same way). */
export { textKey };

/** The first `max` characters of `word` (whole characters, never half a surrogate pair). */
const clip = (word: string, max: number): string => Array.from(word).slice(0, max).join('');

/**
 * The automatic name of a saved text: its first two or three meaningful words (filler and bare
 * numbers skipped), joined by spaces, at most 24 characters and cut at a word — never an
 * ellipsis. A first word longer than 24 characters is cut by characters, as it has no earlier
 * word boundary. A text with no word at all gets `fallback`.
 */
export const autoName = (text: string, fallback: string): string => {
  const words = text.match(WORD) ?? [];
  const meaningful = words.filter(
    (word) => !FILLER.has(word.toLowerCase()) && !NUMBER_ONLY.test(word),
  );
  const pool = meaningful.length > 0 ? meaningful : words;
  let name = '';
  for (const word of pool.slice(0, NAME_WORDS)) {
    const next = name === '' ? word : `${name} ${word}`;
    if (Array.from(next).length > NAME_MAX) {
      break;
    }
    name = next;
  }
  if (name === '') {
    return clip(pool[0] ?? fallback, NAME_MAX);
  }
  return name;
};

/** The key two profile names of one model are compared by (letter case and spacing ignored). */
export const nameKey = textKey;
