import { describe, expect, it } from 'vitest';

import { guideSteps, platformOf, ROOT_PLATFORM_IDS, rootPlatforms } from './root-steps.ts';

describe('platformOf', () => {
  const read = (userAgent: string, touchPoints = 0) => platformOf({ userAgent, touchPoints });

  it('reads the platform from the browser, an iPad that asks for the desktop page included', () => {
    expect(read('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130 Mobile')).toBe('android');
    expect(read('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari')).toBe('ios');
    expect(read('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 5)).toBe('ios');
    expect(read('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome')).toBe('macos');
    expect(read('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome')).toBe('windows');
  });

  it('knows no platform for a browser that names none of them', () => {
    expect(read('Mozilla/5.0 (X11; Linux x86_64) Firefox')).toBeNull();
  });
});

describe('guideSteps', () => {
  it('puts each known platform first and in sight, the others folded, every platform once', () => {
    for (const id of ROOT_PLATFORM_IDS) {
      const { open, folded } = guideSteps(id);
      expect(open.map((one) => one.id)).toEqual([id]);
      expect([...open, ...folded].map((one) => one.id).sort()).toEqual(
        [...ROOT_PLATFORM_IDS].sort(),
      );
    }
  });

  it('shows every platform in sight for one it does not know, in the steps page order', () => {
    const { open, folded } = guideSteps(null);
    expect(open).toEqual(rootPlatforms());
    expect(folded).toEqual([]);
  });
});
