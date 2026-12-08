import { describe, expect, it } from 'vitest';

import { memoryShare } from './memory-share.ts';

describe('the share of a memory', () => {
  it('splits the used memory between the studio and the others so the two parts add up to the whole', () => {
    const share = memoryShare({ totalMb: 65_536, freeMb: 20_480 }, 10_000);
    expect((share?.oursPercent ?? 0) + (share?.othersPercent ?? 0)).toBe(share?.usedPercent);
    expect((share?.oursMb ?? 0) + (share?.othersMb ?? 0)).toBe(share?.usedMb);
  });

  it('keeps the studio’s part inside the used memory, and reads an unreadable memory as none', () => {
    expect(memoryShare({ totalMb: 1000, freeMb: 900 }, 500)?.oursMb).toBe(100);
    expect(memoryShare({ totalMb: 1000, freeMb: 1200 })?.usedPercent).toBe(0);
    expect(memoryShare({ totalMb: 0, freeMb: 0 })).toBeNull();
  });
});
