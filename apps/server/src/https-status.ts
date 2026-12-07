import { HTTPS_CHECK_PATH } from '@onart/contracts';

import { ownIpv4Addresses, systemInterfaces } from './network-addresses.ts';

import type { HttpsProblem, HttpsStatus } from '@onart/contracts';
import type { HttpsChecks, TlsIdentity } from '@onart/core';
import type { InterfaceReader } from './network-addresses.ts';

/** What {@link makeHttpsStatus} reads. */
export interface HttpsStatusDeps {
  readonly identity: Pick<TlsIdentity, 'peek'>;
  readonly checks: Pick<HttpsChecks, 'list'>;
  /** The port the https door holds now, or `undefined` while it is shut. */
  readonly port: () => number | undefined;
  /** Why the door could not open while access is on, or `undefined`. */
  readonly problem: () => HttpsProblem | undefined;
  /** The mDNS name the studio holds, or null. */
  readonly lanName: () => string | null;
  /** This PC's interfaces; the real ones unless a test brings its own. */
  readonly interfaces?: InterfaceReader | undefined;
}

/** What the `https` handlers call. */
export interface HttpsRoutes {
  https: {
    /** `https.status`: the door, the check page's addresses, the root's fingerprint and the check runs. */
    status: () => Promise<HttpsStatus>;
  };
}

/**
 * `https.status`: whether the https door is open (or why it could not open), the check page's address on each of this PC's addresses (and on the name the
 * studio holds) while it is, the stored root's fingerprint (nothing is made by asking) and the check runs. The root's
 * certificate and fingerprint are public; its key never reaches this far.
 */
export const makeHttpsStatus = ({
  identity,
  checks,
  port,
  problem,
  lanName,
  interfaces = systemInterfaces,
}: HttpsStatusDeps): HttpsRoutes['https'] => ({
  status: async () => {
    const open = port();
    const root = await identity.peek();
    const name = lanName();
    const hosts = [...(name === null ? [] : [name]), ...ownIpv4Addresses(interfaces)];
    return {
      on: open !== undefined,
      port: open ?? null,
      problem: problem() ?? null,
      urls:
        open === undefined
          ? []
          : hosts.map((host) => `https://${host}:${String(open)}${HTTPS_CHECK_PATH}`),
      root:
        root === undefined
          ? null
          : { fingerprint: root.fingerprint, notAfter: root.notAfter.toISOString() },
      checks: [...checks.list()],
    };
  },
});
