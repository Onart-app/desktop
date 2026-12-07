import { w } from '../i18n/index.ts';

/**
 * The name of a built-in profile as the parameters panel, the gallery's group heads and the model card's «Параметри» say it, or
 * `undefined` for a profile an adapter added itself (it keeps the label of its manifest).
 */
export function profileWord(name: string): string | undefined {
  const words: Readonly<Record<string, string>> = w().web.shared.lib.profileWords;
  return Object.hasOwn(words, name) ? words[name] : undefined;
}
