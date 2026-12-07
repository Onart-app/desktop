/** The whole numbers a query may carry: `min` (default 0) to `max`. */
export interface CountRange {
  readonly min?: number;
  readonly max: number;
}

/** A whole number of a preset's query within `range` (`fallback` when absent), or a refusal naming the parameter. */
export const countOf = (
  query: URLSearchParams,
  name: string,
  fallback: number,
  range: CountRange,
): number => {
  const { min = 0, max } = range;
  const raw = query.get(name);
  const value = raw === null ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`?${name}= must be a whole number from ${String(min)} to ${String(max)}`);
  }
  return value;
};
