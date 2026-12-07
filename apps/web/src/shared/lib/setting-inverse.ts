/** What a leaf of a patch holds when the settings have no value for it: one word for every leaf, or a word per path of the leaf. */
export type AbsentValue = unknown;

/**
 * The `settings.set` patch that puts back what `patch` is about to change: the same shape, each leaf the value `current`
 * (the settings as the query cache holds them) has at that path, `absent` where it holds none (`null` removes an entry of a record; a
 * folder that was never set is `''`; a function answers per path, for a patch whose keys have different empty words). Only the paths
 * the patch names are read, so a change of one key is rolled back as one key.
 */
export function inversePatch(
  current: unknown,
  patch: unknown,
  absent: AbsentValue = null,
  path: readonly string[] = [],
): unknown {
  if (typeof patch === 'object' && patch !== null && !Array.isArray(patch)) {
    const here =
      typeof current === 'object' && current !== null
        ? (current as Readonly<Record<string, unknown>>)
        : {};
    return Object.fromEntries(
      Object.entries(patch).map(([key, value]) => [
        key,
        inversePatch(here[key], value, absent, [...path, key]),
      ]),
    );
  }
  if (current !== undefined) {
    return current;
  }
  return typeof absent === 'function'
    ? (absent as (at: readonly string[]) => unknown)(path)
    : absent;
}

/** Whether two patches say the same (a change that would put the same values back is no act). */
export function samePatch(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
