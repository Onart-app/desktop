import { describe, expect, it } from 'vitest';

import { makeSessionKey } from './session-key.ts';

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/** A key held, and some bytes to seal. */
const held = () => {
  const key = makeSessionKey();
  key.open();
  return {
    key,
    plain: new TextEncoder().encode('purple-lighthouse-marker, a picture and its prompt'),
  };
};

describe('the session key’s container', () => {
  it('opens to the bytes it sealed, hides them, and seals the same bytes differently each time', () => {
    const { key, plain } = held();

    const first = key.seal(plain);
    const second = key.seal(plain);

    expect(key.unseal(first)).toEqual(Buffer.from(plain));
    expect(text(first)).not.toContain('purple-lighthouse-marker');
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(false);
    expect(key.unseal(second)).toEqual(Buffer.from(plain));
  });

  it('refuses a container that was changed in its header, its ciphertext or its tag, or cut short', () => {
    const { key, plain } = held();
    const sealed = key.seal(plain);
    const flipped = (at: number): Uint8Array => {
      const copy = Uint8Array.from(sealed);
      copy[at] = (copy[at] ?? 0) ^ 1;
      return copy;
    };

    for (const at of [0, 4, 6, 20, sealed.length - 1]) {
      expect(() => key.unseal(flipped(at)), `byte ${String(at)}`).toThrow(
        expect.objectContaining({ code: 'INTERNAL' }) as Error,
      );
    }
    expect(() => key.unseal(sealed.subarray(0, 10))).toThrow(
      expect.objectContaining({ code: 'INTERNAL' }) as Error,
    );
  });

  it('is shut to a container of the previous key and to any call after the key is forgotten', () => {
    const { key, plain } = held();
    const sealed = key.seal(plain);

    key.close();
    expect(() => key.unseal(sealed)).toThrow(
      expect.objectContaining({ code: 'CONFLICT', details: { reason: 'anonymous' } }) as Error,
    );
    expect(() => key.seal(plain)).toThrow(
      expect.objectContaining({ code: 'CONFLICT', details: { reason: 'anonymous' } }) as Error,
    );

    key.open();
    expect(() => key.unseal(sealed)).toThrow(
      expect.objectContaining({ code: 'INTERNAL' }) as Error,
    );
  });
});
