import { w } from '../../shared/i18n/index.ts';
import { missText } from '../../shared/lib/index.ts';

import type { ImportMiss } from '../../shared/lib/index.ts';

/** What an import came to: how many frames it added, how many files were there already, and the misses. */
export interface ImportResult {
  added: number;
  existing: number;
  refused: readonly ImportMiss[];
}

/** The toast of an import. `undo` is set when frames were added: «Скасувати» sends them to the trash. */
export interface ImportToast {
  text: string;
  undo: boolean;
}

/**
 * The one toast of a drop, a paste or a pick («Перетягування»): «Кадр додано», «Додано N
 * кадрів», «Додано 2 кадри, 1 відхилено», «Уже є в колекції», or, when nothing was added, the reason. Null when
 * there was nothing to tell (no file came in).
 */
export function importToast({ added, existing, refused }: ImportResult): ImportToast | null {
  if (added > 0) {
    const words = w().web.features.frameImport;
    const text =
      refused.length === 0
        ? added === 1
          ? words.frameAdded
          : words.framesAdded(added)
        : words.framesAddedRefused(added, refused.length);
    return { text, undo: true };
  }
  if (existing > 0) {
    const words = w().web.features.frameImport;
    return {
      text:
        refused.length === 0
          ? words.alreadyInCollection
          : words.alreadyInCollectionRefused(refused.length),
      undo: false,
    };
  }
  return refused.length === 0 ? null : { text: missText(refused), undo: false };
}
