/**
 * The shell's half of two copies of Onart on one PC (stable and dev share the port and take turns). A start that meets the other copy's
 * studio shows the notice page; its button asks that studio to stop (`system.shutdown` with reason `other-copy`: never forced, refused
 * while it works) and waits until the port is free, after which the start runs again. All through ports.
 */
import { DEV_PRODUCT_NAME, PRODUCT_NAME } from '@onart/contracts/light';

import { isDevCopy } from './app-identity.ts';

import type { ClockPort, CloseRefusal, ShellPorts } from './ports.ts';

/** How often the port is looked at while the other studio stops. */
const CLOSE_POLL_MS = 500;

/**
 * How long the other studio may take to let go of the port: its notice (the app window hears it and closes), then its own stop, which
 * may wait on a loaded engine. Past this the page says the other copy did not answer.
 */
const CLOSE_WAIT_MS = 60_000;

/** The name of the copy that is not this one: this shell is the dev copy or the stable one. */
export const otherCopyName = (): string => (isDevCopy() ? PRODUCT_NAME : DEV_PRODUCT_NAME);

/** What asking the other copy to close came to. */
export type CloseAnswer =
  { readonly kind: 'closed' } | { readonly kind: 'refused'; readonly refusal: CloseRefusal };

/** Waits until nothing answers `/health` on the port; false when the wait ran out first. */
const waitUntilFree = async (
  ports: Pick<ShellPorts, 'health'>,
  clock: ClockPort,
): Promise<boolean> => {
  const until = clock.now() + CLOSE_WAIT_MS;
  while ((await ports.health.check()) !== undefined) {
    if (clock.now() >= until) return false;
    await clock.sleep(CLOSE_POLL_MS);
  }
  return true;
};

/**
 * Asks the other copy's studio to stop and waits for the port to be free. A refusal (it works, an anonymous session lives, no
 * answer, the port still held when the wait ends) comes back as it is, for the page to say; nothing is forced.
 */
export const closeOtherCopy = async (
  ports: Pick<ShellPorts, 'api' | 'health' | 'log'>,
  clock: ClockPort,
): Promise<CloseAnswer> => {
  const asked = await ports.api.makeWay();
  if (!asked.ok) {
    ports.log.info('other-copy-refused', { why: asked.refusal.kind });
    return { kind: 'refused', refusal: asked.refusal };
  }
  if (await waitUntilFree(ports, clock)) {
    ports.log.info('other-copy-closed');
    return { kind: 'closed' };
  }
  ports.log.warn('other-copy-still-running');
  return { kind: 'refused', refusal: { kind: 'unanswered' } };
};
