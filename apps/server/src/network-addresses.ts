import { networkInterfaces } from 'node:os';

import type { HttpsProblem } from '@onart/contracts';
import type { NetworkInterfaceInfo } from 'node:os';

/** What `os.networkInterfaces()` answers: the seam a test replaces (no real interface is read). */
export type InterfaceMap = Readonly<
  Record<
    string,
    readonly Pick<NetworkInterfaceInfo, 'address' | 'family' | 'internal'>[] | undefined
  >
>;

/** Reads this PC's interfaces; the real one is `os.networkInterfaces`. */
export type InterfaceReader = () => InterfaceMap;

/** The real reader. */
export const systemInterfaces: InterfaceReader = () => networkInterfaces();

/** Node says `'IPv4'`; 18.0–18.3 said `4` (the types allow only the string). */
const isIpv4 = (family: string | number): boolean => family === 4 || family === 'IPv4';

/** A link-local (169.254.x.x) address: Windows gives one to an adapter that found no DHCP; no phone reaches it. */
const isLinkLocal = (address: string): boolean => address.startsWith('169.254.');

/**
 * Adapter names of virtual switches and VMs (the keys of `networkInterfaces()`): Hyper-V and WSL2 give the PC a
 * `vEthernet (WSL…)` / `vEthernet (Default Switch)` 172.x address that no phone on the Wi-Fi reaches.
 */
const VIRTUAL_ADAPTER =
  /^vethernet|vmware|vmnet|virtualbox|host-only|hyper-v|docker|\bwsl\b|^veth|^br-/i;

/** The home-network ranges, the usual Wi-Fi first: 192.168/16, 10/8, 172.16/12 (Hyper-V and WSL switches use it too). */
const HOME_RANGES = [/^192\.168\./, /^10\./, /^172\.(?:1[6-9]|2\d|3[01])\./];

/** Whether `address` lies in a home-network range (192.168/16, 10/8, 172.16/12): not Tailscale's 100.64/10, not a public address. */
export const isLanAddress = (address: string): boolean =>
  HOME_RANGES.some((range) => range.test(address));

/** The index of the home range `address` lies in; anything else ranks after all of them. */
const privacyRank = (address: string): number => {
  const rank = HOME_RANGES.findIndex((range) => range.test(address));
  return rank === -1 ? HOME_RANGES.length : rank;
};

/** Orders two dotted quads by their numbers, not their letters. */
const numeric = (a: string, b: string): number => {
  const [left, right] = [a.split('.').map(Number), b.split('.').map(Number)];
  const at = left.findIndex((part, i) => part !== right[i]);
  return at === -1 ? 0 : (left[at] ?? 0) - (right[at] ?? 0);
};

const byRank = (a: string, b: string): number => privacyRank(a) - privacyRank(b) || numeric(a, b);

/**
 * This PC's own IPv4 addresses on its networks: what the phone types after
 * `http://`. Loopback, link-local and virtual-switch (Hyper-V, WSL, VM, Docker) addresses are left out; the home-network ranges come first
 * (192.168.x.x, then 10.x.x.x, then 172.16–31.x.x), each
 * range in numeric order. IPv6 is not served: the studio listens on IPv4 only.
 */
export const ownIpv4Addresses = (read: InterfaceReader = systemInterfaces): string[] => {
  const found = Object.entries(read())
    .filter(([name]) => !VIRTUAL_ADAPTER.test(name))
    .flatMap(([, infos]) => infos ?? [])
    .filter((info) => isIpv4(info.family) && !info.internal && !isLinkLocal(info.address))
    .map((info) => info.address);
  return [...new Set(found)].sort(byRank);
};

/**
 * This PC's own addresses, kept between reads: `current()` is the list as last enumerated,
 * `refresh()` enumerates again (at start, after a settings change, when the settings are read).
 */
export const trackAddresses = (
  read: InterfaceReader,
): { current: () => readonly string[]; refresh: () => readonly string[] } => {
  let addresses = ownIpv4Addresses(read);
  return {
    current: () => addresses,
    refresh: () => {
      addresses = ownIpv4Addresses(read);
      return addresses;
    },
  };
};

/**
 * How the devices' addresses are written: `port` is the https door's, so the addresses are `https://`; absent (a
 * studio with no https door: a test's), they are plain `http://` on the studio's own port. `problem` says why the https door
 * could not open while access is on; `root` is the fingerprint of the root a device installs.
 */
export interface HttpsFace {
  readonly port?: number | undefined;
  readonly problem?: HttpsProblem | undefined;
  readonly root?: string | undefined;
}

/** `<scheme>://<host>:<port>`: https on the door's port when it has one, else http on the studio's. */
const deviceUrl = (host: string, port: number, https: number | undefined): string =>
  https === undefined ? `http://${host}:${String(port)}` : `https://${host}:${String(https)}`;

/**
 * The addresses other devices open, one for each address of the PC, whether or not the studio listens beyond
 * this PC yet (the «Мережа» section shows the address while the access is off, and says by its tone that it does not answer):
 * `https://<ip>:<https port>` while the https door is open or can open (`https`), else `http://<ip>:<port>`.
 */
export const phoneUrls = (addresses: readonly string[], port: number, https?: number): string[] =>
  addresses.map((address) => deviceUrl(address, port, https));

/**
 * `{ nameUrl }` for `networkInForce`: the address on the mDNS name the studio holds, written as `phoneUrls` are;
 * nothing while access is off or no name is held, so the key is absent.
 */
export const nameUrlOf = (
  name: string | null,
  port: number,
  lan: boolean,
  https?: number,
): { nameUrl?: string } => (lan && name !== null ? { nameUrl: deviceUrl(name, port, https) } : {});
