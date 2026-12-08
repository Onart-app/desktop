import type { IconName } from '../icons/registry.ts';

/** The state a connection's row marks at its end: in use, a check running, a key refused, a server that does not answer; none at rest. */
export type ConnState = 'in-use' | 'checking' | 'refused' | 'offline';

/** The mark each state draws on a connection's row, and its tone. */
export const CONN_MARKS: Readonly<
  Record<ConnState, { icon: IconName; tone: 'on' | 'quiet' | 'bad' }>
> = {
  'in-use': { icon: 'pin', tone: 'on' },
  checking: { icon: 'connection-check', tone: 'quiet' },
  refused: { icon: 'alert', tone: 'bad' },
  offline: { icon: 'alert', tone: 'bad' },
};
