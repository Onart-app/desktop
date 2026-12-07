import { normalizeNames } from '../domain/tls-rules.ts';

import type { TlsLeaf, TlsRoot } from '../domain/tls-certificates.ts';
import type { TlsVault } from '../application/ports.ts';

/** A vault in memory that counts what it made: certificates are labels, nothing is signed. */
export interface FakeTlsVault extends TlsVault {
  /** How many roots and leaves were made. */
  readonly made: () => { roots: number; leaves: number };
}

/** Builds an empty fake vault. A new root drops the leaf, as the real one does. */
export const makeFakeTlsVault = (): FakeTlsVault => {
  let root: TlsRoot | undefined;
  let leaf: TlsLeaf | undefined;
  const made = { roots: 0, leaves: 0 };
  const days = (now: Date, count: number): Date => new Date(now.getTime() + count * 86_400_000);
  return {
    made: () => ({ ...made }),
    readRoot: () => Promise.resolve(root),
    makeRoot: (now, count) => {
      made.roots += 1;
      leaf = undefined;
      root = {
        certPem: `root-${String(made.roots)}`,
        fingerprint: 'AA:'.repeat(31) + 'AA',
        notAfter: days(now, count),
      };
      return Promise.resolve(root);
    },
    readLeaf: () => Promise.resolve(leaf),
    makeLeaf: (names, now, count) => {
      made.leaves += 1;
      leaf = {
        certPem: `leaf-${String(made.leaves)}`,
        keyPem: 'key',
        names: normalizeNames(names),
        notAfter: days(now, count),
      };
      return Promise.resolve(leaf);
    },
  };
};
