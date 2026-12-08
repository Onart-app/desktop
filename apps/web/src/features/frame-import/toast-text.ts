import { w } from '../../shared/i18n/index.ts';
import { missText } from '../../shared/lib/index.ts';

import type { MissedFile } from '../../shared/lib/index.ts';

/** What an import came to: how many frames it added, how many files were there already, and the files that missed with their reasons. */
export interface ImportResult {
  added: number;
  existing: number;
  refused: readonly MissedFile[];
}

/** The toast of an import. `undo` is set when frames were added: «Скасувати» sends them to the trash. */
export interface ImportToast {
  text: string;
  undo: boolean;
}

/**
 * The one toast of a drop, a paste or a pick («Перетягування»): «Кадр додано», «Додано N кадрів» or «Уже є в колекції», and under it
 * each refused file by name with its own reason; when nothing was added, the refusals alone. Null when there was nothing to tell
 * (no file came in).
 */
export function importToast({ added, existing, refused }: ImportResult): ImportToast | null {
  const words = w().web.features.frameImport;
  const done =
    added > 0
      ? added === 1
        ? words.frameAdded
        : words.framesAdded(added)
      : existing > 0
        ? words.alreadyInCollection
        : '';
  const missed = missText(refused);
  const text = [done, missed].filter((part) => part !== '').join('\n');
  return text === '' ? null : { text, undo: added > 0 };
}
