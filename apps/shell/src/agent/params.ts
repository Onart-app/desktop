/**
 * Small hand-written validators for request bodies and queries: the shell has no schema
 * library, and a route only needs a few strings, numbers and enums. A validator answers the value
 * or the sentence the caller gets back in a 400.
 */
import { isRecord } from '@onart/contracts/light';

import { isFiniteNumber } from './values.ts';

/** A validated value, or why it was refused. */
export type Parsed<T> = { readonly value: T } | { readonly error: string };

/** The bounds of a number and what it is when absent. */
export interface NumberRange {
  readonly min: number;
  readonly max: number;
  readonly fallback: number;
}

/** Whether `parsed` is a refusal. */
export const refused = <T>(parsed: Parsed<T>): parsed is { readonly error: string } =>
  'error' in parsed;

/** The body as a plain object; an absent body is `{}`. */
export const bodyObject = (body: unknown): Parsed<Record<string, unknown>> => {
  if (body === undefined) return { value: {} };
  if (isRecord(body)) return { value: body };
  return { error: 'the body must be a JSON object' };
};

/** A required non-empty string of at most `max` characters. */
export const requiredString = (
  source: Record<string, unknown>,
  key: string,
  max: number,
): Parsed<string> => {
  const value = source[key];
  if (typeof value !== 'string' || value === '') {
    return { error: `${key} must be a non-empty string` };
  }
  return value.length <= max
    ? { value }
    : { error: `${key} is longer than ${String(max)} characters` };
};

/** An optional string of at most `max` characters. */
export const optionalString = (
  source: Record<string, unknown>,
  key: string,
  max: number,
): Parsed<string | undefined> => {
  if (source[key] === undefined) return { value: undefined };
  return requiredString(source, key, max);
};

const inRange = (key: string, value: number, range: NumberRange): Parsed<number> =>
  value < range.min || value > range.max
    ? { error: `${key} must be from ${String(range.min)} to ${String(range.max)}` }
    : { value };

/** An optional finite number in `[min, max]`; `fallback` when absent. */
export const numberIn = (
  source: Record<string, unknown>,
  key: string,
  range: NumberRange,
): Parsed<number> => {
  const value = source[key];
  if (value === undefined) return { value: range.fallback };
  if (!isFiniteNumber(value)) return { error: `${key} must be a number` };
  return inRange(key, value, range);
};

/** An optional member of `allowed`; `fallback` when absent. */
export const oneOf = <T extends string>(
  source: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  fallback: T,
): Parsed<T> => {
  const value = source[key];
  if (value === undefined) return { value: fallback };
  const found = allowed.find((item) => item === value);
  return found === undefined
    ? { error: `${key} must be one of ${allowed.join(', ')}` }
    : { value: found };
};

/** A query value that is a member of `allowed`; `fallback` when absent. */
export const queryOneOf = <T extends string>(
  query: URLSearchParams,
  key: string,
  allowed: readonly T[],
  fallback: T,
): Parsed<T> => {
  const raw = query.get(key);
  return raw === null || raw === ''
    ? { value: fallback }
    : oneOf({ [key]: raw }, key, allowed, fallback);
};

/** A query value as a whole number in `[min, max]`; `fallback` when absent, an error when not a number. */
export const queryInt = (
  query: URLSearchParams,
  key: string,
  range: NumberRange,
): Parsed<number> => {
  const raw = query.get(key);
  if (raw === null || raw === '') return { value: range.fallback };
  const value = Number(raw);
  if (!Number.isInteger(value)) return { error: `${key} must be a whole number` };
  return inRange(key, value, range);
};

const isName = (item: unknown): item is string =>
  typeof item === 'string' && item.length > 0 && item.length <= 100;

/** A list of at most 50 non-empty strings of at most 100 characters; undefined for anything else. */
export const stringList = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.length <= 50 && value.every(isName) ? value : undefined;

/** The first refusal among `parts`, or undefined when every one passed. */
export const firstRefusal = (
  ...parts: readonly Parsed<unknown>[]
): { readonly error: string } | undefined => parts.find((part) => refused(part));

/** The value of a validator that passed; call it only after {@link firstRefusal} found nothing. */
export const unwrap = <T>(parsed: Parsed<T>): T => {
  if ('error' in parsed) throw new Error(parsed.error);
  return parsed.value;
};
