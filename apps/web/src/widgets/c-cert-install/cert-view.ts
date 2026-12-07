import { HTTPS_CHECK_PATH, HTTPS_CHECK_WORKER_PATH } from '@onart/contracts';

import { isLoopbackHost } from '../../shared/lib/index.ts';

/** What the measure found out about this device's trust in the studio's root. */
export type CertTrust = 'trusted' | 'untrusted' | 'unknown';

/**
 * Where the install notice stands for this page: `pc` (the studio's own PC, which needs no root), `plain` (not over https, so no root is in play),
 * `pending` (the measure has not answered), then what the measure found.
 */
export type CertState = 'pc' | 'plain' | 'pending' | CertTrust;

/** What {@link certState} reads. */
export interface CertContext {
  hostname: string;
  protocol: string;
  /** The measure's answer, or null while it has not answered (or has not run). */
  trust: CertTrust | null;
}

/** The state of this page: only another device over https is ever measured. */
export function certState({ hostname, protocol, trust }: CertContext): CertState {
  if (isLoopbackHost(hostname)) {
    return 'pc';
  }
  if (protocol !== 'https:') {
    return 'plain';
  }
  return trust ?? 'pending';
}

/** The notice shows while the device does not trust the root, or while it cannot be told (a browser that says nothing). */
export const noticeShown = (state: CertState): boolean =>
  state === 'untrusted' || state === 'unknown';

/** Whether the measure is worth running for this page at all. */
export const needsMeasure = (state: CertState): boolean =>
  state === 'pending' || state === 'untrusted' || state === 'unknown';

/** How long the registration is waited for before the device counts as unknown. */
const MEASURE_WAIT_MS = 5000;

/** The part of a browser's service worker container the measure uses. */
export interface WorkerContainer {
  register: (
    script: string,
    options: { scope: string },
  ) => Promise<{ unregister: () => Promise<boolean> }>;
}

/**
 * Measures whether this browser trusts the studio's certificate: it registers the check page's own worker in the check page's own
 * scope (never the app's), which a browser refuses with a security error while the certificate is not trusted, and unregisters it at once.
 * A browser with no workers, any other refusal and a registration that does not answer in time are `unknown`.
 */
export async function measureTrust(
  container: WorkerContainer | undefined,
  waitMs: number = MEASURE_WAIT_MS,
): Promise<CertTrust> {
  if (container === undefined) {
    return 'unknown';
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'unknown'>((resolve) => {
    timer = setTimeout(() => {
      resolve('unknown');
    }, waitMs);
  });
  const attempt = container
    .register(HTTPS_CHECK_WORKER_PATH, { scope: `${HTTPS_CHECK_PATH}/` })
    .then(
      (registration): CertTrust => {
        // a failed unregister loses nothing: the check page's worker only answers every fetch with the network
        void registration.unregister().catch(() => false);
        return 'trusted';
      },
      (error: unknown): CertTrust =>
        error instanceof Error && error.name === 'SecurityError' ? 'untrusted' : 'unknown',
    );
  const answer = await Promise.race([attempt, timeout]);
  clearTimeout(timer);
  return answer;
}
