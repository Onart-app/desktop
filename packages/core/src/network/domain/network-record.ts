import type { NetworkNotice } from '@onart/contracts';

/**
 * A network as the studio tells one from another: the name Windows gives its profile and the hardware address of the default
 * gateway (a router keeps its address when its name is reused by a café's Wi-Fi, and a name survives a replaced router).
 */
export interface NetworkIdentity {
  /** The profile's name, as Windows shows it. */
  readonly name: string;
  /** The default gateway's hardware address, lowercase, hyphen-separated. */
  readonly gateway: string;
}

/** What the studio keeps about networks: those it was used on with access on, and why it last closed access by itself. */
export interface NetworkRecord {
  /** Newest first. */
  readonly known: readonly NetworkIdentity[];
  /** Present from the moment access was closed on an unknown network until access is turned on again. */
  readonly notice?: NetworkNotice | undefined;
}

/** How many networks the record keeps: the oldest go first (the record is bounded). */
export const MAX_KNOWN_NETWORKS = 32;

/** Whether two identities name the same network. */
export const sameNetwork = (a: NetworkIdentity, b: NetworkIdentity): boolean =>
  a.name === b.name && a.gateway === b.gateway;

/** The record with `network` known, first, and the notice kept as it was. */
export const withKnown = (record: NetworkRecord, network: NetworkIdentity): NetworkRecord => ({
  ...record,
  known: [network, ...record.known.filter((one) => !sameNetwork(one, network))].slice(
    0,
    MAX_KNOWN_NETWORKS,
  ),
});
