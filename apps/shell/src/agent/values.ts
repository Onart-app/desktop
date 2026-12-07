/**
 * Small readers for values of unknown shape: the protocol's answers and request bodies
 * arrive as `unknown`, and each reader turns «not what I expected» into a plain default instead of
 * a branch at the call site.
 */

import { isRecord } from '@onart/contracts/light';

/** Whether `value` is a finite number. */
export const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** `value` as an object; `{}` when it is anything else. */
export const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

/** `value` as an array; `[]` when it is anything else. */
export const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** `value` when it is a string, else `fallback`. */
export const textOf = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

/** `value` when it is a finite number, else `fallback`. */
export const numberOf = (value: unknown, fallback = 0): number =>
  isFiniteNumber(value) ? value : fallback;

/** The property `key` of `source` when it is an object, else undefined. */
export const fieldOf = (source: unknown, key: string): unknown => asRecord(source)[key];

/** The first of `values` that is a non-empty string, or `''`. */
export const firstText = (...values: readonly unknown[]): string =>
  values.map((value) => textOf(value)).find((text) => text !== '') ?? '';
