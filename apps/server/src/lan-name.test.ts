import { describe, expect, it, vi } from 'vitest';
import { settle } from '@onart/core/testing';

import { makeLanName } from './lan-name.ts';

import type { MdnsAnswer, MdnsQuestion, MdnsSocket } from './lan-name.ts';
import type { Logger } from 'pino';

/** A fake socket: records what is sent, feeds queries and responses in, and lets a "device" answer a probe. */
const fakeSocket = (claimedBy: Readonly<Record<string, string>> = {}) => {
  let onQuery: (q: readonly MdnsQuestion[]) => void = () => undefined;
  const responders = new Set<(a: readonly MdnsAnswer[]) => void>();
  const hear = (answers: readonly MdnsAnswer[]): void => {
    for (const handler of [...responders]) {
      handler(answers);
    }
  };
  const sent: MdnsAnswer[][] = [];
  const queried: string[] = [];
  const state = { destroyed: false };
  const socket: MdnsSocket = {
    onQuery: (handler) => {
      onQuery = handler;
    },
    onResponse: (handler) => {
      responders.add(handler);
      return () => {
        responders.delete(handler);
      };
    },
    query: (name) => {
      queried.push(name);
      const owner = claimedBy[name];
      if (owner !== undefined) {
        hear([{ name, type: 'A', ttl: 120, data: owner }]);
      }
    },
    respond: (answers) => {
      sent.push([...answers]);
      return Promise.resolve();
    },
    destroy: () => {
      state.destroyed = true;
      return Promise.resolve();
    },
  };
  return {
    socket,
    sent,
    queried,
    state,
    responders,
    /** Another device's response packet reaches the studio. */
    hear,
    ask: (...questions: MdnsQuestion[]) => {
      onQuery(questions);
    },
  };
};

const log = { warn: vi.fn(), info: vi.fn() } as unknown as Logger;
const ADDRESSES = ['192.168.1.20', '10.0.0.4'];
const asked = (name: string, type = 'A'): MdnsQuestion => ({ name, type });

const setup = (
  claimedBy: Record<string, string> = {},
  addresses: readonly string[] = ADDRESSES,
) => {
  const fake = fakeSocket(claimedBy);
  const open = vi.fn(() => fake.socket);
  const onChange = vi.fn();
  const lan = makeLanName({
    open,
    addresses: () => addresses,
    log,
    onChange,
    wait: () => Promise.resolve(),
  });
  return { fake, open, lan, onChange };
};

describe('onart.local over mDNS', () => {
  it('opens nothing and holds no name before start', () => {
    const { open, lan } = setup();
    expect(open).not.toHaveBeenCalled();
    expect(lan.current()).toBeNull();
  });

  it('takes onart.local, announces it with the PC’s addresses and answers its queries', async () => {
    const { fake, lan } = setup();
    expect(await lan.start()).toBe('onart.local');
    expect(lan.current()).toBe('onart.local');
    expect(fake.queried).toEqual(['onart.local']);
    expect(fake.sent).toEqual([
      ADDRESSES.map((data) => ({ name: 'onart.local', type: 'A', ttl: 120, data })),
    ]);
    fake.ask(asked('Onart.Local'));
    fake.ask(asked('onart.local', 'ANY'));
    expect(fake.sent).toHaveLength(3);
    expect(fake.sent[2]?.map((a) => a.data)).toEqual(ADDRESSES);
  });

  it('answers nothing for other names or other record types', async () => {
    const { fake, lan } = setup();
    await lan.start();
    fake.ask(asked('printer.local'), asked('onart-2.local'), asked('onart.local', 'AAAA'));
    expect(fake.sent).toHaveLength(1);
  });

  it('says goodbye with TTL 0 and closes the socket on stop, then answers nothing', async () => {
    const { fake, lan } = setup();
    await lan.start();
    await lan.stop();
    expect(lan.current()).toBeNull();
    expect(fake.sent[1]?.map((a) => a.ttl)).toEqual([0, 0]);
    expect(fake.state.destroyed).toBe(true);
    fake.ask(asked('onart.local'));
    expect(fake.sent).toHaveLength(2);
    await lan.stop();
    expect(fake.sent).toHaveLength(2);
  });

  it('takes onart-2.local when another device already answers onart.local', async () => {
    const { fake, lan } = setup({ 'onart.local': '192.168.1.99' });
    expect(await lan.start()).toBe('onart-2.local');
    expect(fake.queried).toEqual(['onart.local', 'onart-2.local']);
    fake.ask(asked('onart.local'));
    fake.ask(asked('onart-2.local'));
    expect(fake.sent.map((s) => s[0]?.name)).toEqual(['onart-2.local', 'onart-2.local']);
  });

  it('does not count its own address as a clash', async () => {
    const { lan } = setup({ 'onart.local': '192.168.1.20' });
    expect(await lan.start()).toBe('onart.local');
  });

  it('gives up with no name when nine names are taken', async () => {
    const taken = Object.fromEntries(
      ['onart.local', ...Array.from({ length: 8 }, (_, i) => `onart-${String(i + 2)}.local`)].map(
        (name) => [name, '192.168.1.99'],
      ),
    );
    const { fake, lan } = setup(taken);
    expect(await lan.start()).toBeNull();
    expect(fake.state.destroyed).toBe(true);
  });

  it('is quiet, not fatal, when the socket cannot open', async () => {
    const lan = makeLanName({
      open: () => {
        throw new Error('EACCES');
      },
      addresses: () => ADDRESSES,
      log,
    });
    expect(await lan.start()).toBeNull();
    expect(lan.current()).toBeNull();
  });
});

describe('onart.local after the start', () => {
  const rival = { name: 'onart.local', type: 'A', ttl: 120, data: '192.168.1.99' } as const;

  it('leaves no listener of a probe behind: only the watch on the taken name', async () => {
    const { fake, lan } = setup({ 'onart.local': '192.168.1.99' });
    await lan.start();
    expect(fake.queried).toEqual(['onart.local', 'onart-2.local']);
    expect(fake.responders.size).toBe(1);
    await lan.stop();
    expect(fake.responders.size).toBe(0);
  });

  it('takes the next name by the same rule when another device claims the taken one, and says so', async () => {
    const { fake, lan, onChange } = setup();
    await lan.start();
    fake.hear([rival]);
    await settle();
    expect(lan.current()).toBe('onart-2.local');
    expect(fake.queried).toEqual(['onart.local', 'onart-2.local']);
    // goodbye to the lost name, then the announcement of the new one
    expect(fake.sent[1]?.map((a) => [a.name, a.ttl])).toEqual([
      ['onart.local', 0],
      ['onart.local', 0],
    ]);
    expect(fake.sent[2]?.map((a) => a.name)).toEqual(['onart-2.local', 'onart-2.local']);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(fake.responders.size).toBe(1);
    // and the new name is watched too
    fake.hear([{ ...rival, name: 'onart-2.local' }]);
    await settle();
    expect(lan.current()).toBe('onart-3.local');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('is not shaken by its own answer, by a goodbye or by another name', async () => {
    const { fake, lan, onChange } = setup();
    await lan.start();
    fake.hear([
      { ...rival, data: '192.168.1.20' },
      { ...rival, ttl: 0 },
      { ...rival, name: 'printer.local' },
    ]);
    await Promise.resolve();
    expect(lan.current()).toBe('onart.local');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('holds no name, and closes the socket, when a later clash finds every other name taken', async () => {
    const taken = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [`onart-${String(i + 2)}.local`, '192.168.1.99']),
    );
    const { fake, lan, onChange } = setup(taken);
    expect(await lan.start()).toBe('onart.local');
    fake.hear([rival]);
    await settle();
    expect(fake.state.destroyed).toBe(true);
    expect(lan.current()).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('answers with the home-network addresses only, never a Tailscale 100.x one', async () => {
    const { fake, lan } = setup({}, ['100.101.102.103', '192.168.1.20', '10.0.0.4']);
    await lan.start();
    expect(fake.sent[0]?.map((a) => a.data)).toEqual(['192.168.1.20', '10.0.0.4']);
    fake.ask(asked('onart.local'));
    expect(fake.sent[1]?.map((a) => a.data)).toEqual(['192.168.1.20', '10.0.0.4']);
    await lan.stop();
    expect(fake.sent[2]?.map((a) => a.data)).toEqual(['192.168.1.20', '10.0.0.4']);
  });
});
