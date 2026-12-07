import { leafDue, LEAF_DAYS, normalizeNames, ROOT_DAYS, rootDue } from '../domain/tls-rules.ts';

import type { Clock } from '../../system/index.ts';
import type { TlsLeaf, TlsRoot } from '../domain/tls-certificates.ts';
import type { TlsVault } from './ports.ts';

/** What {@link makeTlsIdentity} needs. */
export interface TlsIdentityDeps {
  readonly vault: TlsVault;
  readonly clock: Clock;
}

/** The studio's certificate identity: the root devices install and the leaf the https listener presents. */
export interface TlsIdentity {
  /** The stored root, or `undefined` before it was first needed. Makes nothing. */
  peek(): Promise<TlsRoot | undefined>;
  /** The root, made now when there is none or it is near its end (then the leaf is made again too). */
  root(): Promise<TlsRoot>;
  /**
   * The leaf naming `names` (an address or a DNS name each): the stored one while it is valid for all of them, else a new one.
   * Cheap while nothing is due (answered from memory), so the https door asks at every connection.
   */
  leaf(names: readonly string[]): Promise<TlsLeaf>;
}

/**
 * The use case behind https for other devices: makes the root on first need, a leaf for the names the studio answers to, and
 * makes them again by the rules of `tls-rules.ts`. One call at a time, so two callers never write the vault together.
 */
export const makeTlsIdentity = ({ vault, clock }: TlsIdentityDeps): TlsIdentity => {
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = turn.then(run);
    turn = next.catch(() => undefined); // the caller of `run` hears its failure; the next call still runs
    return next;
  };

  const ensureRoot = async (): Promise<{ root: TlsRoot; fresh: boolean }> => {
    const now = clock.now();
    const stored = await vault.readRoot();
    if (stored !== undefined && !rootDue(stored, now)) {
      return { root: stored, fresh: false };
    }
    return { root: await vault.makeRoot(now, ROOT_DAYS), fresh: true };
  };

  // the leaf handed out last and the root it was checked against: the https door asks at every connection, so a leaf still
  // good for the names is answered from memory, and the vault is read only when one is due
  let held: { root: TlsRoot; leaf: TlsLeaf } | undefined;

  return {
    peek: () => vault.readRoot(),
    root: () =>
      inTurn(async () => {
        const { root, fresh } = await ensureRoot();
        if (fresh) {
          held = undefined;
        }
        return root;
      }),
    leaf: (names) =>
      inTurn(async () => {
        const wanted = normalizeNames(names);
        const now = clock.now();
        if (held !== undefined && !rootDue(held.root, now) && !leafDue(held.leaf, wanted, now)) {
          return held.leaf;
        }
        const { root, fresh } = await ensureRoot();
        const stored = fresh ? undefined : await vault.readLeaf();
        const leaf =
          stored !== undefined && !leafDue(stored, wanted, now)
            ? stored
            : await vault.makeLeaf(wanted, now, LEAF_DAYS);
        held = { root, leaf };
        return leaf;
      }),
  };
};
