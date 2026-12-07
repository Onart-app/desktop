import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';

import { trackAddresses } from '../network-addresses.ts';
import { allowedHosts, hostGuard } from './guards.ts';

import type { InterfaceMap } from '../network-addresses.ts';
import type { Logger } from 'pino';

describe('allowedHosts', () => {
  it('answers itself on its port and nothing else by default', () => {
    expect([...allowedHosts(9240, [])]).toEqual(['127.0.0.1:9240', 'localhost:9240']);
  });

  it("adds this PC's own addresses with the port, and the extra names exactly as given", () => {
    const hosts = allowedHosts(9240, ['pc.ts.net'], ['192.168.1.20', '10.0.0.4']);
    expect(hosts).toEqual(
      new Set([
        '127.0.0.1:9240',
        'localhost:9240',
        '192.168.1.20:9240',
        '10.0.0.4:9240',
        'pc.ts.net',
      ]),
    );
  });

  it('takes the mDNS name the studio holds, with the port and in lowercase', () => {
    const hosts = allowedHosts(9240, [], [], ['Onart.local']);
    expect(hosts.has('onart.local:9240')).toBe(true);
    expect(hosts.has('onart.local:9241')).toBe(false);
    expect(hosts.has('onart.local')).toBe(false);
    expect(hosts.has('other.local:9240')).toBe(false);
  });

  it('does not take an own address on another port, or without one', () => {
    const hosts = allowedHosts(9240, [], ['192.168.1.20']);
    expect(hosts.has('192.168.1.20:9241')).toBe(false);
    expect(hosts.has('192.168.1.20')).toBe(false);
    expect(hosts.has('192.168.1.21:9240')).toBe(false);
  });
});

describe('hostGuard from an own address', () => {
  const log = { warn: vi.fn() } as unknown as Logger;
  const app = (own: () => readonly string[]): Hono => {
    const hono = new Hono();
    hono.use(hostGuard(() => allowedHosts(9240, [], own()), log));
    hono.get('/health', (c) => c.text('ok'));
    return hono;
  };
  const status = async (hono: Hono, host: string): Promise<number> =>
    (await hono.request('/health', { headers: { host } })).status;

  it('lets the phone in by the PC address, and refuses any other address or a name', async () => {
    const hono = app(() => ['192.168.1.20']);
    expect(await status(hono, '192.168.1.20:9240')).toBe(200);
    expect(await status(hono, '192.168.1.99:9240')).toBe(400);
    expect(await status(hono, 'evil.example:9240')).toBe(400);
    expect(await status(hono, '192.168.1.20')).toBe(400);
  });

  it('follows the addresses at each request (a new Wi-Fi address)', async () => {
    let own = ['192.168.1.20'];
    const hono = app(() => own);
    expect(await status(hono, '192.168.1.77:9240')).toBe(400);
    own = ['192.168.1.77'];
    expect(await status(hono, '192.168.1.77:9240')).toBe(200);
    expect(await status(hono, '192.168.1.20:9240')).toBe(400);
  });
});

describe('hostGuard with a recheck', () => {
  const log = { warn: vi.fn() } as unknown as Logger;

  it('re-reads the interfaces once on a miss, so a new address works without a settings call', async () => {
    let wifi: InterfaceMap = {
      wifi: [{ address: '192.168.1.20', family: 'IPv4', internal: false }],
    };
    const tracked = trackAddresses(() => wifi);
    const hono = new Hono();
    hono.use(
      hostGuard(
        () => allowedHosts(9240, [], tracked.current()),
        log,
        () => allowedHosts(9240, [], tracked.refresh()),
      ),
    );
    hono.get('/health', (c) => c.text('ok'));
    const status = async (host: string): Promise<number> =>
      (await hono.request('/health', { headers: { host } })).status;

    expect(await status('192.168.1.20:9240')).toBe(200);
    wifi = { wifi: [{ address: '192.168.1.77', family: 'IPv4', internal: false }] };
    expect(await status('192.168.1.77:9240')).toBe(200);
    expect(await status('192.168.1.99:9240')).toBe(400);
    expect(await status('evil.example:9240')).toBe(400);
  });
});
