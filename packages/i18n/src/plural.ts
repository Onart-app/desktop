import type { Language } from './languages.ts';

/** The three forms of a Ukrainian noun after a number: one (1 кадр), few (2 кадри), many (5 кадрів). */
interface UkForms {
  readonly one: string;
  readonly few: string;
  readonly many: string;
}

/** The two forms of an English noun after a number: one (1 frame), other (2 frames). */
interface EnForms {
  readonly one: string;
  readonly other: string;
}

const RULES = {
  uk: new Intl.PluralRules('uk'),
  en: new Intl.PluralRules('en'),
} as const satisfies Record<Language, Intl.PluralRules>;

/**
 * The form of a noun that agrees with `n` in `lang`: 1 кадр, 2 кадри, 5 кадрів, 21 кадр, 11 кадрів, and 1.5 кадри (the
 * Ukrainian `other`, a fraction, takes the few form). The forms' shape is the language's own, so an English word given
 * Ukrainian forms (or the other way round) is a `tsc` error.
 */
export function count(lang: 'uk', n: number, forms: UkForms): string;
export function count(lang: 'en', n: number, forms: EnForms): string;
export function count(lang: Language, n: number, forms: UkForms | EnForms): string {
  const category = RULES[lang].select(n);
  if (lang === 'uk') {
    const uk = forms as UkForms;
    return category === 'one' ? uk.one : category === 'many' ? uk.many : uk.few;
  }
  const en = forms as EnForms;
  return category === 'one' ? en.one : en.other;
}
