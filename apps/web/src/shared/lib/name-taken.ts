import { sameName } from '@onart/contracts';

/**
 * `nameTaken(others.map((one) => one.name))` — the question a name field asks while a name is typed: is it another thing's? It
 * compares the way the studio does (`sameName`, any letter case), so the field refuses what the studio would, before the press.
 * `names` are the other things' names: the thing being renamed is left out by the caller.
 */
export function nameTaken(names: readonly string[]): (name: string) => boolean {
  return (name) => names.some((other) => sameName(other, name));
}
