// The network module: which networks the studio was used on, and the watch that keeps access from other devices off on a
// network it was not. `apps/server` wires it over infra's Windows probe and record file.
export {
  EMPTY_LOOKS,
  makeNetworkWatch,
  NETWORK_CHECK_MS,
  NETWORK_REREAD_MS,
} from './application/watch-network.ts';
export type { NetworkWatch, NetworkWatchDeps } from './application/watch-network.ts';
export type { NetworkProbe, NetworkRecordStore } from './application/ports.ts';
export { MAX_KNOWN_NETWORKS, sameNetwork, withKnown } from './domain/network-record.ts';
export type { NetworkIdentity, NetworkRecord } from './domain/network-record.ts';
export { makeTlsIdentity } from './application/make-tls-identity.ts';
export type { TlsIdentity, TlsIdentityDeps } from './application/make-tls-identity.ts';
export { keepHttpsChecks } from './application/keep-https-checks.ts';
export type { HttpsChecks } from './application/keep-https-checks.ts';
export type { TlsVault } from './application/ports.ts';
export type { TlsLeaf, TlsRoot } from './domain/tls-certificates.ts';
export {
  LEAF_DAYS,
  leafDue,
  normalizeNames,
  RENEW_BEFORE_DAYS,
  ROOT_DAYS,
  rootDue,
} from './domain/tls-rules.ts';
