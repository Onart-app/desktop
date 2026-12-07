import { describe, expect, it } from 'vitest';

import { evaluate } from './expression.ts';
import { extractJson } from './json-text.ts';

const names = (entries: Record<string, number>) => new Map(Object.entries(entries));

describe('evaluate', () => {
  it('reads the templates’ own expressions the way the engine does', () => {
    expect(evaluate('max(((a + 15) // 16) * 16, 256)', names({ a: 1000 }))).toBe(1008);
    expect(evaluate('max(((a + 15) // 16) * 16, 256)', names({ a: 100 }))).toBe(256);
    expect(evaluate('a & -8', names({ a: 1449 }))).toBe(1448);
  });

  it('follows Python: floor division, the divisor’s sign, a power binding tighter than a minus, half-even rounding', () => {
    expect(evaluate('-7 // 2', names({}))).toBe(-4);
    expect(evaluate('-7 % 3', names({}))).toBe(2);
    expect(evaluate('-2 ** 2', names({}))).toBe(-4);
    expect(evaluate('round(a) + round(b)', names({ a: 2.5, b: 3.5 }))).toBe(6);
  });

  it('answers nothing for what it does not know, so the node stays in the graph', () => {
    expect(evaluate('a + c', names({ a: 1 }))).toBeUndefined();
    expect(evaluate('exec(a)', names({ a: 1 }))).toBeUndefined();
    expect(evaluate('a +', names({ a: 1 }))).toBeUndefined();
    expect(evaluate('a / 0', names({ a: 1 }))).toBeUndefined();
    expect(evaluate('a << -1', names({ a: 1 }))).toBeUndefined();
    expect(evaluate('a $ 2', names({ a: 1 }))).toBeUndefined();
  });
});

describe('extractJson', () => {
  const text = 'noise {oops {"Turbo": {"num_steps": 12, "tag": "it\'s"}, "Plain": 20} tail';

  it('takes a key of the first valid object and shows it as Python’s str() does', () => {
    expect(extractJson(text, 'Plain')).toBe('20');
    expect(extractJson(text, 'Turbo')).toBe(`{'num_steps': 12, 'tag': "it's"}`);
  });

  it('answers an empty text for an absent key or no object', () => {
    expect(extractJson(text, 'None')).toBe('');
    expect(extractJson('no braces', 'a')).toBe('');
  });
});
