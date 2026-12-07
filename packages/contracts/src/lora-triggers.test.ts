import { describe, expect, it } from 'vitest';

import { splitTriggerWords } from './lora-triggers.ts';

describe('splitTriggerWords', () => {
  it.each([
    ['', []],
    ['  ,, ', []],
    ['l3n0v0', ['l3n0v0']],
    [' a ,b,, a , c d ', ['a', 'b', 'c d']],
  ])('%j gives %j', (text, expected) => {
    expect(splitTriggerWords(text)).toEqual(expected);
  });
});
