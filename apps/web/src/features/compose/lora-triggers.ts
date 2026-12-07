import type { LoraSetting } from './profiles.ts';
import type { LoraEntry } from '@onart/contracts';

/** The longest folder name in the saved-prompts row. */
const FOLDER_NAME_MAX = 24;

/** The longest trigger word a chip shows whole; the phrase that goes into the prompt is never cut. */
export const TRIGGER_CHIP_MAX = 40;

/** One LoRA's trigger words as a folder of the saved-prompts row. */
export interface TriggerFolder {
  /** The catalog name: the folder's identity while it is open. */
  name: string;
  /** What the chip and the back chip say: the LoRA's label, cut at a word to {@link FOLDER_NAME_MAX}. */
  label: string;
  /** The trigger words, whole and in the catalog's order. */
  words: readonly string[];
}

/**
 * `text` cut to at most `max` characters at the last word break (a space, `-`, `_`, `.`, `/` or a comma), with no «…»;
 * a text with no break in range is cut hard, and a text that fits comes back as it is.
 */
export function cutAtWord(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const head = text.slice(0, max + 1);
  const breaks = [...head.matchAll(/[\s\-_./,]+/g)].filter((one) => one.index > 0);
  const at = breaks.at(-1)?.index;
  return (at === undefined ? text.slice(0, max) : text.slice(0, at)).trim();
}

/**
 * The folders of the saved-prompts row: one per LoRA of the draft that the catalog knows and that has at least one
 * trigger word, in the draft's order. A LoRA the catalog no longer lists, or without words, has no folder.
 */
export function triggerFolders(
  draftLoras: readonly LoraSetting[],
  entries: readonly LoraEntry[] | undefined,
): TriggerFolder[] {
  const byName = new Map((entries ?? []).map((entry) => [entry.name, entry]));
  return draftLoras.flatMap((lora) => {
    const entry = byName.get(lora.name);
    if (entry === undefined || entry.triggerWords.length === 0) {
      return [];
    }
    return [
      {
        name: entry.name,
        label: cutAtWord(entry.label, FOLDER_NAME_MAX),
        words: entry.triggerWords,
      },
    ];
  });
}
