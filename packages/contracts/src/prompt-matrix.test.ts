import { describe, expect, it } from 'vitest';

import { expandMatrix, MAX_ACT_FRAMES, matrixSize, sharedSeeds } from './prompt-matrix.ts';

describe('expandMatrix', () => {
  it('gives one prompt per combination, the first group changing slowest', () => {
    expect(expandMatrix('a {red|blue} {cube|ball}')).toEqual([
      'a red cube',
      'a red ball',
      'a blue cube',
      'a blue ball',
    ]);
    expect(matrixSize('a {red|blue} {cube|ball}')).toBe(4);
  });

  it('substitutes options as typed, then tidies the spaces of a prompt that had a group', () => {
    expect(expandMatrix('cat{| in a hat}')).toEqual(['cat', 'cat in a hat']);
    expect(expandMatrix('cat{|, in a hat}')).toEqual(['cat', 'cat, in a hat']);
    expect(expandMatrix('a { red | blue } cube')).toEqual(['a red cube', 'a blue cube']);
    expect(expandMatrix('{ red | blue } cube')).toEqual(['red cube', 'blue cube']);
    expect(expandMatrix('a { | blue } cube')).toEqual(['a cube', 'a blue cube']);
    expect(expandMatrix('a\t{x|y}  b\n c')).toEqual(['a x b\n c', 'a y b\n c']);
  });

  it('returns a prompt with no group untouched, double spaces included', () => {
    expect(expandMatrix('a  b')).toEqual(['a  b']);
  });

  it('leaves a group holding a double quote as text, JSON-like prompts included', () => {
    expect(expandMatrix('{"a":{"b":"x|y"}}')).toEqual(['{"a":{"b":"x|y"}}']);
    expect(matrixSize('{"a":{"b":"x|y"}}')).toBe(1);
    expect(expandMatrix('{"k":"x|y"} {a|b}')).toEqual(['{"k":"x|y"} a', '{"k":"x|y"} b']);
  });

  it.each(['plain', 'a {cube}', '{"k": 1}', 'a {} b', 'a { b', 'a } b', ''])(
    'leaves %j alone: no group without a pipe inside one pair of braces',
    (prompt) => {
      expect(expandMatrix(prompt)).toEqual([prompt]);
      expect(matrixSize(prompt)).toBe(1);
    },
  );

  it('does not nest: only the inner group is one', () => {
    expect(expandMatrix('{a|{b|c}}')).toEqual(['{a|b}', '{a|c}']);
  });

  it('refuses more combinations than one act may take, building none', () => {
    const options = Array.from({ length: 9 }, (_, index) => String(index)).join('|');
    const big = `{${options}} {${options}}`;
    expect(matrixSize(big)).toBe(81);
    expect(() => expandMatrix(big)).toThrow(RangeError);
    expect(expandMatrix(big, 100)).toHaveLength(81);
    expect(expandMatrix(`{${options}} {a|b}`)).toHaveLength(18);
    expect(MAX_ACT_FRAMES).toBe(64);
  });
});

describe('sharedSeeds', () => {
  const counter = () => {
    let next = 100;
    return () => next++;
  };

  it('draws a count (or none: one) once, as a list', () => {
    expect(sharedSeeds({ count: 3 }, counter())).toEqual([100, 101, 102]);
    expect(sharedSeeds(undefined, counter())).toEqual([100]);
  });

  it('draws different seeds when the generator repeats itself', () => {
    const values = [5, 5, 6];
    expect(sharedSeeds({ count: 2 }, () => values.shift() ?? 0)).toEqual([5, 6]);
  });

  it('spells out a list and a range, and never draws for them', () => {
    const never = (): number => {
      throw new Error('drawn');
    };
    expect(sharedSeeds([7, 7, 8], never)).toEqual([7, 8]);
    expect(sharedSeeds({ from: 10, to: 12 }, never)).toEqual([10, 11, 12]);
  });
});
