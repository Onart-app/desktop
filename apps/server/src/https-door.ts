import { hostname } from 'node:os';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { keepHttpsChecks, makeTlsIdentity } from '@onart/core';
import { isDnsName, makeTlsVault, systemClock } from '@onart/infra';

import { makeLanListener } from './listen.ts';

import type { Server } from 'node:http';
import type { HttpsProblem } from '@onart/contracts';
import type { HttpsChecks, TlsIdentity } from '@onart/core';
import type { Logger } from 'pino';
import type { StudioConfig } from './config.ts';
import type { PortedListener } from './listen.ts';
import type { HttpsFace } from './network-addresses.ts';
import type { SettingsStore } from './settings.ts';

/**
 * What https for other devices is made of: the studio's certificate identity (files in `<data>/tls`), the check runs the devices
 * posted (in memory) and the port the https door binds. A stand-in door (`lanDoor`) never opens one.
 */
export interface LanTls {
  readonly identity: TlsIdentity;
  readonly checks: HttpsChecks;
  /** The port the https door binds; `null`: the studio has none. */
  readonly port: number | null;
}

/** Opens the certificate identity in `<data>/tls`, the check runs and the https port the studio is given (`httpsPort` of the options, else `ports.https`). */
export const openTls = (
  config: Pick<StudioConfig, 'dataDir' | 'ports'>,
  options: { httpsPort?: number | null | undefined },
): LanTls => ({
  identity: makeTlsIdentity({
    vault: makeTlsVault(join(config.dataDir, 'tls')),
    clock: systemClock,
  }),
  checks: keepHttpsChecks({ clock: systemClock }),
  port: options.httpsPort === undefined ? config.ports.https : options.httpsPort,
});

/** The mDNS name the leaf always carries, whichever name the studio holds (a clash makes it `onart-2`). */
const LEAF_LAN_NAME = 'onart.local';

/** The names of this PC itself, which its own browser opens the studio by. */
const LEAF_LOCAL_NAMES = ['localhost', '127.0.0.1'];

/**
 * Every name the leaf carries: each address of the PC's interfaces in use (the home network, the tailnet), the PC's own names
 * (`localhost`, its host name), `onart.local` and the name the studio holds. A host name a certificate cannot hold is left out.
 */
export const leafNames = (
  addresses: readonly string[],
  hostName: string,
  held: string | null,
): string[] => {
  const host = hostName.trim().toLowerCase();
  return [
    ...addresses,
    ...LEAF_LOCAL_NAMES,
    ...(isDnsName(host) ? [host] : []),
    LEAF_LAN_NAME,
    ...(held === null ? [] : [held]),
  ];
};

/** What stopped the https door from opening: a port that is held (`busy`), anything else (`failed`: the certificate or its key's rights). */
const problemOf = (error: unknown, port: number): HttpsProblem =>
  error instanceof AppError && error.code === 'CONFLICT' && port > 0
    ? { reason: 'busy', port }
    : { reason: 'failed' };

/**
 * The https door: the network listener's twin that speaks TLS. Each time it opens it asks the identity for a
 * leaf naming every address the PC has now, `onart.local` and the name the studio holds, so a new address gets a new leaf at
 * the next open and a leaf with 30 days left is made again; the root is made on the first open.
 */
export const httpsDoor = (
  http: Server,
  https: LanTls,
  from: {
    host: string | undefined;
    settings: Pick<SettingsStore, 'refreshAddresses'>;
    names: { current: () => string | null };
    log: Logger;
  },
): PortedListener =>
  makeLanListener({
    http,
    port: () => https.port ?? 0,
    host: from.host,
    log: from.log.child({ module: 'https' }),
    secure: async () => {
      const leaf = await https.identity.leaf(
        leafNames(from.settings.refreshAddresses(), hostname(), from.names.current()),
      );
      return { key: leaf.keyPem, cert: leaf.certPem };
    },
  });

/**
 * What the https door shows of itself: why it is not open though access is on (`problem`), the root's fingerprint once the studio
 * has made it, and the moves that set them. No plain door stands in for one that fails.
 */
export const keepHttps = (doors: { https: PortedListener | undefined }, tls: LanTls) => {
  let problem: HttpsProblem | undefined;
  let root: string | undefined;

  /** Opens or closes the https door; a door that cannot open says why (`problem`) and no other device is served. */
  const switchHttps = async (on: boolean, log: Logger): Promise<void> => {
    problem = undefined;
    try {
      await doors.https?.set(on);
      if (on && doors.https !== undefined) {
        root = (await tls.identity.root()).fingerprint;
      }
    } catch (error) {
      // a busy port or a certificate that cannot be made leaves the door shut: no http stands in for it
      problem = problemOf(error, tls.port ?? 0);
      log.error({ err: error }, 'https listener failed');
    }
  };

  return {
    switchHttps,
    /** Reads the root's fingerprint from the files (nothing is made): the «Мережа» row shows it before the door first opens after a start. */
    readRoot: async (): Promise<void> => {
      root = (await tls.identity.peek().catch(() => undefined))?.fingerprint;
    },
    /** Where the https door stands, for the addresses `networkInForce` gives out. */
    face: (): HttpsFace => {
      const open = doors.https?.port();
      const planned = tls.port !== null && tls.port > 0 ? tls.port : undefined;
      return { port: doors.https === undefined ? undefined : (open ?? planned), problem, root };
    },
    /** The PC's addresses changed: an open door presents a leaf naming them from the next handshake, one that could not open tries once more (a port may be free now). */
    addressesChanged: async (log: Logger): Promise<void> => {
      if (doors.https?.on() === true) {
        await doors.https.refresh().catch((error: unknown) => {
          log.error({ err: error }, 'https certificate renewal failed');
        });
      } else if (doors.https !== undefined) {
        await switchHttps(true, log);
      }
    },
  };
};
