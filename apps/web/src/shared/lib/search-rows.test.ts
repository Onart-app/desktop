import { describe, expect, it } from 'vitest';

import { searchRows } from './search-rows.ts';

describe('searchRows', () => {
  it('keeps every row while the list is short, whatever was typed', () => {
    const { search, keep } = searchRows(3, 3, 'zzz');
    expect(search).toBe(false);
    expect(keep('Flux')).toBe(true);
  });

  it('keeps the rows holding every typed word, in any order and case', () => {
    const { search, keep } = searchRows(4, 3, '  dev FLUX ');
    expect(search).toBe(true);
    expect(keep('flux-1 dev')).toBe(true);
    expect(keep('flux-1 schnell')).toBe(false);
  });

  it('keeps every row for an empty query', () => {
    expect(searchRows(9, 3, '').keep('anything')).toBe(true);
  });
});
