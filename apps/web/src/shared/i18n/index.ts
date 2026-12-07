// The SPA's language: the tree of words and the formatters of the language the window speaks (skill add-words).
import { formatLocale, makeFormat, uk } from '@onart/i18n';
import { computed, shallowRef } from 'vue';

import type { Format, Language, Tree } from '@onart/i18n';

/** What a language is for the window: its tree, its formatters, swapped together so no frame mixes two. */
interface Speech {
  readonly language: Language;
  readonly tree: Tree;
  readonly format: Format;
}

/** The English tree, loaded by the first switch to it and kept: the Ukrainian one is always in the bundle (it is the source). */
let english: Tree | undefined;

const speech = shallowRef<Speech>({
  language: 'uk',
  tree: uk,
  format: makeFormat(formatLocale('uk', navigator.languages)),
});

/** The language the window speaks now. */
export const language = computed(() => speech.value.language);

/**
 * The words of the current language, a tree of objects typed by the Ukrainian one (`w().web.shared.lib.plural.frame(2)`).
 * Read it inside a function (a render, a `computed`, a view function): the read is tracked, so a switch of language redraws.
 * A read at module scope or in the top level of a `<script setup>` is frozen at the first language, and the words guard refuses it.
 */
export const w = (): Tree => speech.value.tree;

/** The number and date formatters of the current language (`f().gb(bytes)`); read it like {@link w}. */
export const f = (): Format => speech.value.format;

/** Loads the English tree; a test holds it to prove the order of two switches. */
const importEnglish = async (): Promise<Tree> => (await import('@onart/i18n/en')).en;

/** The newest switch asked for: a slower English load of an earlier call never sets the language after a later call. */
let latest = 0;

/**
 * Switches the window to `next`, live: loads the English tree the first time (`load` is the loader, given only by a test), then swaps
 * the tree and the formatters and sets `<html lang>`. The last call wins: a fast `en` then `uk` ends in `uk`, whichever import
 * finishes first. The formatting locale is the device's own tag when its base is `next` (`en-GB` keeps its dates), else the
 * base; `deviceTags` is the device's preference list (`navigator.languages`).
 */
export async function setLanguage(
  next: Language,
  deviceTags: readonly string[] = navigator.languages,
  load: () => Promise<Tree> = importEnglish,
): Promise<void> {
  latest += 1;
  const mine = latest;
  if (next === 'en') {
    english ??= await load();
  }
  if (mine !== latest) {
    return;
  }
  speech.value = {
    language: next,
    tree: next === 'en' && english !== undefined ? english : uk,
    format: makeFormat(formatLocale(next, deviceTags)),
  };
  document.documentElement.lang = next;
}
