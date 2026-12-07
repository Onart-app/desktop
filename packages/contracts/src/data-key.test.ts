import { describe, expect, it } from 'vitest';

import { dataKeyOfPath } from './data-key.ts';

describe('dataKeyOfPath', () => {
  it('is the first 12 hex characters of the SHA-256 of the lower-cased path, across a block edge', () => {
    // SHA-256 of "abc": ba7816bf8f01cfea...; of 56 characters (two blocks): 248d6a61d20638b8...
    expect(dataKeyOfPath('ABC')).toBe('ba7816bf8f01');
    expect(dataKeyOfPath('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d206',
    );
  });

  it('gives one key to two spellings of a folder and two keys to two folders', () => {
    expect(dataKeyOfPath('C:\\Users\\Me\\Onart\\data')).toBe(
      dataKeyOfPath('c:\\users\\me\\onart\\DATA'),
    );
    expect(dataKeyOfPath('E:\\a')).not.toBe(dataKeyOfPath('E:\\b'));
  });
});
