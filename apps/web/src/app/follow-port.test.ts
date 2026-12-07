import { describe, expect, it } from 'vitest';

import { followedAddress } from './follow-port.ts';

const page = (
  port: string,
  pathname = '/app/',
): { href: string; port: string; pathname: string } => ({
  href: `http://127.0.0.1:${port}${pathname}#/p/abc?settings=network`,
  port,
  pathname,
});

describe('following the studio to its new port', () => {
  it('loads the same page from the new port', () => {
    expect(followedAddress(9240, 9300, page('9240'))).toBe(
      'http://127.0.0.1:9300/app/#/p/abc?settings=network',
    );
  });

  it('stays put when nothing moved, nothing was known, or the page is served by something else', () => {
    expect(followedAddress(9240, 9240, page('9240'))).toBeNull();
    expect(followedAddress(undefined, 9300, page('9240'))).toBeNull();
    expect(followedAddress(9240, 9300, page('9242'))).toBeNull(); // the dev server proxies to the studio
    expect(followedAddress(9240, 9300, page('9240', '/elsewhere/'))).toBeNull();
  });
});
