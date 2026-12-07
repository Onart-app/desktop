/**
 * One property that exists only when it has a value, to spread into an object literal. The shell's
 * config and port inputs use `exactOptionalPropertyTypes`, so `{ key: undefined }` is not the same as
 * no key; `...optional('key', value)` says so in one expression instead of a ternary per property.
 */

/** `{ [key]: value }`, or `{}` when `value` is undefined. */
export const optional = <K extends string, V>(
  key: K,
  value: V | undefined,
): Partial<Record<K, V>> => (value === undefined ? {} : ({ [key]: value } as Record<K, V>));
