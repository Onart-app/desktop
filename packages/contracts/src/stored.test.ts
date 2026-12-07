import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { parseStored } from './stored.ts';

const Inner = z.strictObject({ size: z.int().min(1) });
const Shape = z.strictObject({
  name: z.string(),
  inner: Inner,
  list: z.array(Inner).optional(),
  byKey: z.record(z.string(), Inner).optional(),
  either: z
    .union([z.strictObject({ a: z.string() }), z.strictObject({ b: z.number() })])
    .optional(),
});

describe('parseStored', () => {
  it('reads a record that holds only known keys as the plain parse does, with nothing ignored', () => {
    const parsed = parseStored(Shape, { name: 'x', inner: { size: 1 } });
    expect(parsed.success).toBe(true);
    expect(parsed.ignored).toEqual([]);
  });

  it('drops an unknown key at the top and inside a section, and names each path', () => {
    const parsed = parseStored(Shape, { name: 'x', extra: 1, inner: { size: 1, more: true } });
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({ name: 'x', inner: { size: 1 } });
    expect([...parsed.ignored].sort()).toEqual(['extra', 'inner.more']);
  });

  it('fails when an unknown key sits beside a wrong value', () => {
    const parsed = parseStored(Shape, { name: 'x', extra: 1, inner: { size: 0 } });
    expect(parsed.success).toBe(false);
    expect(parsed.ignored).toEqual([]);
  });

  it('drops an unknown key inside a list item and a record value', () => {
    const parsed = parseStored(Shape, {
      name: 'x',
      inner: { size: 1 },
      list: [{ size: 1 }, { size: 2, newer: 1 }],
      byKey: { one: { size: 3, newer: 'a' } },
    });
    expect(parsed.success).toBe(true);
    expect([...parsed.ignored].sort()).toEqual(['byKey.one.newer', 'list.1.newer']);
    expect(parsed.data?.list).toEqual([{ size: 1 }, { size: 2 }]);
  });

  it('drops an unknown key inside the branch of a union that fits otherwise, and fails when none fits', () => {
    const fits = parseStored(Shape, {
      name: 'x',
      inner: { size: 1 },
      either: { b: 2, newer: 1 },
    });
    expect(fits.success).toBe(true);
    expect(fits.data?.either).toEqual({ b: 2 });
    expect(fits.ignored).toEqual(['either.newer']);

    const none = parseStored(Shape, { name: 'x', inner: { size: 1 }, either: { b: 'no', z: 1 } });
    expect(none.success).toBe(false);
  });

  it('never changes its input', () => {
    const input = {
      name: 'x',
      extra: 1,
      inner: { size: 1, more: true },
      list: [{ size: 1, q: 1 }],
    };
    const before = structuredClone(input);
    parseStored(Shape, input);
    expect(input).toEqual(before);
  });

  it('keeps the refinements of the schema in force on the second parse, and names the refinement that fails', () => {
    const Refined = z
      .strictObject({ low: z.int(), high: z.int() })
      .refine((range) => range.low <= range.high, { message: 'inverted' });
    expect(parseStored(Refined, { low: 1, high: 2, newer: 1 }).success).toBe(true);
    const inverted = parseStored(Refined, { low: 3, high: 2, newer: 1 });
    expect(inverted.success).toBe(false);
    expect(inverted.error?.issues.map((issue) => issue.message)).toContain('inverted');
  });
});
