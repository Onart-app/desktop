import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { firstAndMore } from './memory-holders.ts';

const words = () => w().web.entities.memory.holders;

describe('firstAndMore', () => {
  it('names the first process and counts the rest, once each', () => {
    expect(firstAndMore([])).toBeNull();
    expect(firstAndMore(['a.exe', 'a.exe'])).toBe('a.exe');
    expect(firstAndMore(['a.exe', 'b.exe', 'c.exe'])).toBe(words().andMore('a.exe', 2));
  });
});
