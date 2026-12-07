import { describe, expect, it } from 'vitest';

import { KEYS_ENTRY, moreEntries, QR_ENTRY } from './more-entries.ts';

describe('the phone layout’s keys and QR rows', () => {
  it('holds the keys and then the QR on the PC itself, with the bar icons’ own icon and keycaps', () => {
    const entries = moreEntries({ pc: true });

    expect(entries).toEqual([KEYS_ENTRY, QR_ENTRY]);
    expect(entries.map((entry) => entry.icon)).toEqual(['keyboard', 'qr-code']);
    expect(entries[0]?.kbd).toBeTruthy();
  });

  it('offers neither on another device (no keyboard, no PC to open the studio on)', () => {
    expect(moreEntries({ pc: false })).toEqual([]);
  });
});
