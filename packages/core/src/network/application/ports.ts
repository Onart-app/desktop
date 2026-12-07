import type { TlsLeaf, TlsRoot } from '../domain/tls-certificates.ts';
import type { NetworkIdentity, NetworkRecord } from '../domain/network-record.ts';

/** Reads which network the PC is on now (infra: Windows' connection profile and the default route). */
export interface NetworkProbe {
  /**
   * The network of the default route, or `undefined` when the PC has none (offline) or its gateway has no hardware address
   * yet. A read that fails rejects.
   */
  identify(): Promise<NetworkIdentity | undefined>;
}

/** Keeps the {@link NetworkRecord} between runs (infra: a small JSON file in the data folder). */
export interface NetworkRecordStore {
  /** The record; `undefined` when none was ever written, an empty one when the file cannot be read. */
  read(): Promise<NetworkRecord | undefined>;
  /** Replaces the record. */
  write(record: NetworkRecord): Promise<void>;
}

/**
 * Makes and keeps the studio's own certificate authority (infra: files in the data folder). It decides nothing: when a root or a
 * leaf is made again is the use case's rule. The root's key stays inside it.
 */
export interface TlsVault {
  /** The stored root; `undefined` when none was ever made or the files cannot be read. */
  readRoot(): Promise<TlsRoot | undefined>;
  /** Makes a new root valid for `days` from `now`, replaces the stored one and drops the leaf it signed. */
  makeRoot(now: Date, days: number): Promise<TlsRoot>;
  /** The stored leaf; `undefined` when none was ever made, the files cannot be read or no root signs it. */
  readLeaf(): Promise<TlsLeaf | undefined>;
  /** Makes a leaf for `names` signed by the stored root, valid for at most `days` (never past the root's end), and stores it. */
  makeLeaf(names: readonly string[], now: Date, days: number): Promise<TlsLeaf>;
}
