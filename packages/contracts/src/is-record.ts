/**
 * Whether `value` is a plain object (not null, not an array): the first look at anything that came off the wire or a
 * file, before its keys are read. The one guard every parser of unknown JSON shares.
 */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
