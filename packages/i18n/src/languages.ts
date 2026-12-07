/** The languages the studio speaks: Ukrainian is the source of every tree, English the second. */
const LANGUAGES = ['uk', 'en'] as const;

/** One of the studio's languages. */
export type Language = (typeof LANGUAGES)[number];

/** The base of a BCP 47 tag, lower-case: `uk-UA` → `uk`. */
const baseOf = (tag: string): string => tag.split('-')[0]?.toLowerCase() ?? '';

/**
 * The language a device's preference list asks for: the first tag whose base is one of ours; English when none is (the
 * studio never falls back to a missing word, but it does to a language it has).
 */
export function resolve(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const base = baseOf(tag);
    const found = LANGUAGES.find((language) => language === base);
    if (found !== undefined) {
      return found;
    }
  }
  return 'en';
}

/**
 * The locale a language's numbers and dates are formatted in: the device's own tag when its base is `language`
 * (`en-GB` keeps its dates), else the language's base.
 */
export function formatLocale(language: Language, deviceTags: readonly string[]): string {
  const own = deviceTags.find((tag) => baseOf(tag) === language);
  return own ?? language;
}
