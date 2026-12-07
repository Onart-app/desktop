import { describe, expect, it } from 'vitest';

import { makeFixedClock } from '../../system/testing/index.ts';
import { makeFakeTlsVault } from '../testing/index.ts';
import { makeTlsIdentity } from './make-tls-identity.ts';

const START = '2026-11-14T10:00:00.000Z';
const NAMES = ['192.168.1.20', 'onart.local'];

const identity = () => {
  const clock = makeFixedClock(START);
  const vault = makeFakeTlsVault();
  return { clock, vault, tls: makeTlsIdentity({ vault, clock }) };
};

/** The clock moved `days` ahead of the start. */
const later = (days: number): string =>
  new Date(Date.parse(START) + days * 86_400_000).toISOString();

describe('the studio’s certificate identity', () => {
  it('makes the root and a leaf on first need, then keeps both while nothing changed', async () => {
    const { vault, tls } = identity();
    expect(await tls.peek()).toBeUndefined();
    const first = await tls.leaf(NAMES);
    expect(await tls.leaf([...NAMES].reverse())).toBe(first);
    expect(vault.made()).toEqual({ roots: 1, leaves: 1 });
  });

  it('makes a new leaf, under the same root, when an address is new', async () => {
    const { vault, tls } = identity();
    await tls.leaf(NAMES);
    const moved = await tls.leaf(['192.168.1.77', 'onart.local']);
    expect(moved.names).toEqual(['192.168.1.77', 'onart.local']);
    expect(vault.made()).toEqual({ roots: 1, leaves: 2 });
  });

  it('makes a new leaf once fewer than 30 days of it are left, and not before', async () => {
    const { clock, vault, tls } = identity();
    await tls.leaf(NAMES);
    clock.set(later(367)); // 31 days left of 398
    await tls.leaf(NAMES);
    expect(vault.made().leaves).toBe(1);
    clock.set(later(369));
    await tls.leaf(NAMES);
    expect(vault.made()).toEqual({ roots: 1, leaves: 2 });
  });

  it('makes a new root only when it would end before a leaf does, and signs a new leaf with it', async () => {
    const { clock, vault, tls } = identity();
    await tls.leaf(NAMES);
    clock.set(later(3650 - 400)); // a leaf made now would end past the root
    await tls.leaf(NAMES);
    expect(vault.made()).toEqual({ roots: 2, leaves: 2 });
  });
});
