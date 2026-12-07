import makeMdns from 'multicast-dns';

import type { MdnsOpener, MdnsSocket } from './lan-name.ts';

/**
 * The real mDNS socket (`multicast-dns` on UDP 5353, all interfaces): the only file that imports the library. A socket
 * error (the port refused, an interface gone) is swallowed here, because it must never reach the studio's process; a dead
 * socket just stops answering.
 */
export const openMdnsSocket: MdnsOpener = (): MdnsSocket => {
  const mdns = makeMdns();
  mdns.on('error', () => undefined);
  return {
    onQuery: (handler) => {
      mdns.on('query', (packet) => {
        handler(packet.questions?.map((q) => ({ name: q.name, type: q.type })) ?? []);
      });
    },
    onResponse: (handler) => {
      const listener = (packet: {
        answers?: readonly { type: string; name: string; ttl?: number; data: unknown }[];
      }): void => {
        handler(
          (packet.answers ?? []).flatMap((a) =>
            a.type === 'A' && typeof a.data === 'string'
              ? [{ name: a.name, type: 'A' as const, ttl: a.ttl ?? 0, data: a.data }]
              : [],
          ),
        );
      };
      mdns.on('response', listener);
      return () => {
        mdns.off('response', listener);
      };
    },
    query: (name) => {
      mdns.query({ questions: [{ name, type: 'A' }] });
    },
    respond: (answers) =>
      new Promise((resolve) => {
        mdns.respond({ answers: answers.map((a) => ({ ...a })) }, () => {
          resolve();
        });
      }),
    destroy: () =>
      new Promise((resolve) => {
        mdns.destroy(() => {
          resolve();
        });
      }),
  };
};
