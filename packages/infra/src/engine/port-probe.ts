import { connect } from 'node:net';

import type { PortProbe } from '@onart/core';

/** What `makePortProbe` takes; for tests. */
export interface PortProbeOptions {
  /** One look may take this long before it counts as «not listening»; 1 s. */
  readonly timeoutMs?: number;
}

/**
 * core's `PortProbe`: a TCP connection to `127.0.0.1:<port>` that is accepted means something listens. It speaks no protocol, so
 * it depends on no server's transport. Never throws: a refusal, a timeout or an abort is `false`.
 */
export const makePortProbe = (options: PortProbeOptions = {}): PortProbe => {
  const timeoutMs = options.timeoutMs ?? 1000;
  return {
    listening: (port, signal) =>
      new Promise((resolve) => {
        if (signal?.aborted === true) {
          resolve(false);
          return;
        }
        const socket = connect({ host: '127.0.0.1', port });
        const done = (answer: boolean): void => {
          socket.destroy();
          resolve(answer);
        };
        socket.setTimeout(timeoutMs, () => {
          done(false);
        });
        socket.once('connect', () => {
          done(true);
        });
        socket.once('error', () => {
          done(false);
        });
        signal?.addEventListener(
          'abort',
          () => {
            done(false);
          },
          { once: true },
        );
      }),
  };
};
