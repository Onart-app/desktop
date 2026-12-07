import type { NetworkIdentity, NetworkRecord } from '../domain/network-record.ts';
import type { NetworkProbe, NetworkRecordStore } from '../application/ports.ts';

// The network module's fakes: a probe a test points at a network, and a record kept in memory.

/** A probe the test controls: the network it answers, and a read that fails. */
export interface FakeNetworkProbe extends NetworkProbe {
  /** The network the PC is on from now on; `undefined` is no network. */
  moveTo(network: NetworkIdentity | undefined): void;
  /** Makes the next reads reject (`false` ends it). */
  failing(on: boolean): void;
  /** Where the PC is: the network a read answers, `unreadable` while reads fail. */
  readonly at: () => NetworkIdentity | undefined | 'unreadable';
  /** How many reads were made. */
  readonly reads: () => number;
  /** Holds the next read until the returned function is called (a read that takes a second); it then answers the network the PC is on by then. */
  hold(): () => void;
}

/** Builds a probe on `start`. */
export const makeFakeNetworkProbe = (start?: NetworkIdentity): FakeNetworkProbe => {
  let at = start;
  let failing = false;
  let reads = 0;
  let held: Promise<void> | undefined;
  return {
    identify: async () => {
      reads += 1;
      const waiting = held;
      held = undefined;
      await waiting;
      if (failing) {
        throw new Error('the network cannot be read');
      }
      return at;
    },
    hold: () => {
      let release!: () => void;
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
    moveTo: (network) => {
      at = network;
    },
    failing: (on) => {
      failing = on;
    },
    at: () => (failing ? 'unreadable' : at),
    reads: () => reads,
  };
};

/** A record kept in memory; `current` is what the file would hold. */
export interface MemoryNetworkRecords extends NetworkRecordStore {
  current: NetworkRecord;
  /** Whether a record was ever written (or given): `read` answers `undefined` until then. */
  readonly kept: () => boolean;
}

/** Builds a store holding `start`; with none, a studio that never kept a record. */
export const makeMemoryNetworkRecords = (start?: NetworkRecord): MemoryNetworkRecords => {
  let kept = start !== undefined;
  const store: MemoryNetworkRecords = {
    current: start ?? { known: [] },
    kept: () => kept,
    read: () => Promise.resolve(kept ? store.current : undefined),
    write: (record) => {
      kept = true;
      store.current = record;
      return Promise.resolve();
    },
  };
  return store;
};

export { makeFakeTlsVault } from './tls-vault.ts';
