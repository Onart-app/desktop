import { w } from '../../shared/i18n/index.ts';

const words = () => w().web.entities.memory.holders;

/** The first of some processes' names and how many more there are: «chrome.exe, ще 2»; null for none. Repeats are one. */
export function firstAndMore(names: readonly string[]): string | null {
  const [first, ...rest] = [...new Set(names)];
  return first === undefined ? null : rest.length > 0 ? words().andMore(first, rest.length) : first;
}
