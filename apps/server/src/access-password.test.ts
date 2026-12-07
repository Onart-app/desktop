import { describe, expect, it } from 'vitest';

import {
  fingerprintOf,
  hashPassword,
  newDeviceToken,
  tokenId,
  verifyPassword,
} from './access-password.ts';

describe('the stored password', () => {
  it('verifies the password it was made from and nothing else', async () => {
    const stored = await hashPassword('hunter22');
    expect(await verifyPassword('hunter22', stored)).toBe(true);
    expect(await verifyPassword('hunter23', stored)).toBe(false);
    expect(await verifyPassword('', stored)).toBe(false);
  });

  it('keeps the password out of the stored text and salts each hash', async () => {
    const [one, two] = [await hashPassword('hunter22'), await hashPassword('hunter22')];
    expect(one).toMatch(/^scrypt\$16384\$8\$1\$[\w-]+\$[\w-]+$/);
    expect(one).not.toContain('hunter22');
    expect(one).not.toBe(two);
    expect(fingerprintOf(one)).not.toBe(fingerprintOf(two));
  });

  it('treats a unicode password as the same text however it is composed', async () => {
    const stored = await hashPassword('café-pass');
    expect(await verifyPassword('café-pass', stored)).toBe(true);
  });

  it('never matches text that is not one of its hashes, and never runs an absurd cost', async () => {
    expect(await verifyPassword('x', 'plaintext')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$16384$8$1$AAAA')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$4294967296$8$1$AAAA$BBBB')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$16384$8$1$AAAA$')).toBe(false);
  });

  it('refuses a cost that asks for more than 64 MiB (128·N·r) without running it', async () => {
    const started = Date.now();
    // 4 GiB, 1 GiB and 128 MiB: each was inside the old per-number caps or just above 64 MiB
    for (const cost of ['1048576$32$1', '1048576$8$1', '131072$8$1', '32768$32$1']) {
      expect(
        await verifyPassword('x', `scrypt$${cost}$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAA`),
      ).toBe(false);
    }
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('makes device tokens that are random and stored only as their hash', () => {
    const [one, two] = [newDeviceToken(), newDeviceToken()];
    expect(one).not.toBe(two);
    expect(one.length).toBeGreaterThanOrEqual(43);
    expect(tokenId(one)).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenId(one)).not.toContain(one);
  });
});
