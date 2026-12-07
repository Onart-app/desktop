import { describe, expect, it } from 'vitest';

import { optional } from './optional.ts';

describe('optional', () => {
  it('is the property when there is a value, including falsy ones', () => {
    expect({ a: 1, ...optional('b', 'x') }).toEqual({ a: 1, b: 'x' });
    expect({ ...optional('n', 0), ...optional('f', false), ...optional('s', '') }).toEqual({
      n: 0,
      f: false,
      s: '',
    });
  });

  it('is no key at all when the value is undefined', () => {
    expect(Object.keys({ a: 1, ...optional('b', undefined) })).toEqual(['a']);
  });
});
