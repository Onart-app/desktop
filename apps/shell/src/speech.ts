/**
 * The shell's language: the words of the tray, the pages and the native boxes (skill add-words). Ukrainian is the source and is
 * always loaded; English loads by the first switch to it. Read {@link words} inside a function, never at module scope, so a
 * switch of language is seen by the next page or menu.
 */
import { uk } from '@onart/i18n';

import type { Language, Tree } from '@onart/i18n';

/** The English tree, loaded by the first switch to it and kept. */
let english: Tree | undefined;

let current: Language = 'uk';

/** The shell's words in the language it speaks now (`words().tray.quit`). */
export const words = (): Tree['shell'] =>
  (current === 'en' && english !== undefined ? english : uk).shell;

/** The language the shell speaks now: the pages carry it as `<html lang>`. */
export const shellLanguage = (): Language => current;

/** Loads the English tree; a test holds it to prove the order of two switches. */
const importEnglish = async (): Promise<Tree> => (await import('@onart/i18n/en')).en;

/** The newest switch asked for: a slower English load of an earlier call never sets the language after a later call. */
let latest = 0;

/**
 * Switches the shell to `next`, loading the English tree the first time (`load` is the loader, given only by a test). The last
 * call wins: a fast `en` then `uk` ends in `uk`, whichever import finishes first.
 */
export const setShellLanguage = async (
  next: Language,
  load: () => Promise<Tree> = importEnglish,
): Promise<void> => {
  latest += 1;
  const mine = latest;
  if (next === 'en') {
    english ??= await load();
  }
  if (mine === latest) current = next;
};
