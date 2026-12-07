import { describe, expect, it } from 'vitest';

import { createLease, LEASE_TTL_SEC } from './lease.ts';

const lease = () => {
  let clock = 0;
  return {
    lease: createLease(() => clock),
    advance: (sec: number) => {
      clock += sec * 1000;
    },
  };
};

describe('lease', () => {
  it('grants a free lease and renews it for its holder', () => {
    const { lease: l, advance } = lease();
    expect(l.acquire('a').granted).toBe(true);
    advance(LEASE_TTL_SEC - 1);
    expect(l.acquire('a').granted).toBe(true);
    advance(LEASE_TTL_SEC - 1);
    // Each request of the holder restarted the 20 s, so it is still the holder's.
    expect(l.holder()).toBe('a');
  });

  it('refuses another caller with the holder and the seconds left, at least 1', () => {
    const { lease: l, advance } = lease();
    l.acquire('a');
    advance(5);
    expect(l.acquire('b')).toEqual({ granted: false, holder: 'a', ttlSec: LEASE_TTL_SEC - 5 });
    advance(LEASE_TTL_SEC - 5 - 0.2);
    expect(l.acquire('b')).toEqual({ granted: false, holder: 'a', ttlSec: 1 });
  });

  it('frees the lease when the TTL passes', () => {
    const { lease: l, advance } = lease();
    l.acquire('a');
    advance(LEASE_TTL_SEC);
    expect(l.holder()).toBeUndefined();
    expect(l.acquire('b').granted).toBe(true);
  });

  it('releases only for the holder', () => {
    const { lease: l } = lease();
    l.acquire('a');
    expect(l.release('b')).toBe(false);
    expect(l.holder()).toBe('a');
    expect(l.release('a')).toBe(true);
    expect(l.acquire('b').granted).toBe(true);
  });
});
