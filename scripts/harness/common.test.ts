import { describe, expect, it } from 'vitest';

import { wantsHelp } from './common.ts';

describe('wantsHelp', () => {
  it('answers --help and -h, wherever they stand', () => {
    expect(wantsHelp(['--help'])).toBe(true);
    expect(wantsHelp(['a', '-h'])).toBe(true);
    expect(wantsHelp(['a', '-m', 'a=x'])).toBe(false);
  });
});
