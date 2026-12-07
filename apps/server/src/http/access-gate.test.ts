import { ACCESS_UNLOCK_PATH, DEVICE_COOKIE } from '@onart/contracts';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';

import { fingerprintOf, hashPassword } from '../access-password.ts';
import { makeUnlockLimiter } from '../unlock-limit.ts';
import { isOpenPath, isThePc, mountAccess, streamGuard } from './access-gate.ts';

import type { AccessGateDeps } from './access-gate.ts';
import type { Logger } from 'pino';

const base = {
  host: '127.0.0.1:9240',
  peer: '127.0.0.1',
  tailscaleUser: undefined,
  own: () => ['192.168.1.5'],
};

describe('who the PC itself is', () => {
  it('is a loopback connection to a loopback host, in any spelling of the peer', () => {
    expect(isThePc(base)).toBe(true);
    expect(isThePc({ ...base, peer: '::1', host: 'localhost:9240' })).toBe(true);
    expect(isThePc({ ...base, peer: '::ffff:127.0.0.1' })).toBe(true);
  });

  it("is a connection from one of the PC's own addresses (a browser opened at the PC's network address)", () => {
    expect(isThePc({ ...base, peer: '192.168.1.5', host: '192.168.1.5:9240' })).toBe(true);
    expect(isThePc({ ...base, peer: '::ffff:192.168.1.5', host: '192.168.1.5:9240' })).toBe(true);
  });

  it("tries the PC's addresses once more before it takes a peer for another device", () => {
    const request = { ...base, peer: '10.0.0.9', host: '10.0.0.9:9240' };
    expect(isThePc(request)).toBe(false);
    expect(isThePc({ ...request, refresh: () => ['10.0.0.9'] })).toBe(true);
  });

  it('is not another device on the network, nor an unnamed peer', () => {
    expect(isThePc({ ...base, peer: '192.168.1.77', host: '192.168.1.5:9240' })).toBe(false);
    expect(isThePc({ ...base, peer: undefined })).toBe(false);
  });

  it('is not a proxied request: a loopback peer with a tailnet host, or any tailnet login', () => {
    // Tailscale Serve connects from 127.0.0.1 and keeps the client's Host
    expect(isThePc({ ...base, host: 'pc.tailnet.ts.net' })).toBe(false);
    expect(isThePc({ ...base, tailscaleUser: 'lead@example.test' })).toBe(false);
    expect(isThePc({ ...base, peer: '192.168.1.5', tailscaleUser: 'lead@example.test' })).toBe(
      false,
    );
  });
});

describe('a proxied request is not the PC', () => {
  it('is another device when a loopback peer carries a forwarding header, whatever its Host says', () => {
    // a tagged tailnet device behind Serve can write `Host: localhost` and no login header comes with it
    expect(isThePc({ ...base, host: 'localhost:9240', forwarded: true })).toBe(false);
    expect(isThePc({ ...base, peer: '::1', host: 'localhost:9240', forwarded: true })).toBe(false);
    expect(isThePc({ ...base, forwarded: false })).toBe(true);
  });
});

/** Fakes for the gate: the hash in force can be swapped, a session is a known token. */
const gateWorld = async () => {
  const state = {
    hash: (await hashPassword('right-password')) as string | undefined,
    tokens: new Map<string, string>(),
  };
  const time = { at: Date.UTC(2026, 9, 20, 12) };
  const deps: AccessGateDeps = {
    passwordHash: () => state.hash,
    ownAddresses: () => ['192.168.1.5'],
    refreshAddresses: () => ['192.168.1.5'],
    sessions: {
      check: (token, fingerprint) => token !== undefined && state.tokens.get(token) === fingerprint,
      add: (token, fingerprint) => {
        state.tokens.set(token, fingerprint);
        return Promise.resolve();
      },
    } as AccessGateDeps['sessions'],
    limiter: makeUnlockLimiter({ now: () => new Date(time.at) }),
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() } as unknown as Logger,
  };
  const app = new Hono();
  mountAccess(app, deps);
  const guards: (() => boolean)[] = [];
  app.get('/stream', (c) => {
    guards.push(streamGuard(c, deps));
    return c.text('open');
  });
  /** A request as the socket of `peer` would carry it. */
  const from = (peer: string, path: string, init: RequestInit = {}) =>
    app.request(path, init, { incoming: { socket: { remoteAddress: peer } } });
  return { state, deps, from, guards };
};

describe('the unlock call counts a client by its address', () => {
  const wrong = (
    from: Awaited<ReturnType<typeof gateWorld>>['from'],
    peer: string,
    login: string,
  ) =>
    from(peer, ACCESS_UNLOCK_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'tailscale-user-login': login },
      body: JSON.stringify({ password: 'wrong-password' }),
    });
  const reasonOf = async (response: Response): Promise<unknown> =>
    ((await response.json()) as { details?: { reason?: string } }).details?.reason;

  it('stays limited when a LAN device writes a new Tailscale-User-Login with every try', async () => {
    const { from } = await gateWorld();
    const reasons: unknown[] = [];
    for (let i = 0; i < 7; i += 1) {
      reasons.push(
        await reasonOf(await wrong(from, '192.168.1.77', `mallory${String(i)}@example.test`)),
      );
    }
    expect(reasons.slice(0, 4)).toEqual(Array<string>(4).fill('wrong-password'));
    expect(reasons.slice(5)).toEqual(['wait', 'wait']);
    // nor does the address written another way buy tries for the same header
    expect(await reasonOf(await wrong(from, '192.168.1.77', 'fresh@example.test'))).toBe('wait');
  });

  it('keeps another LAN device and the PC apart from the one that is waiting', async () => {
    const { from } = await gateWorld();
    for (let i = 0; i < 6; i += 1) {
      await wrong(from, '192.168.1.77', 'x');
    }
    expect(await reasonOf(await wrong(from, '192.168.1.78', 'x'))).toBe('wrong-password');
  });

  it('tells apart the tailnet users behind Serve, which sets the header itself on a loopback connection', async () => {
    const { from } = await gateWorld();
    for (let i = 0; i < 6; i += 1) {
      await wrong(from, '127.0.0.1', 'a@example.test');
    }
    expect(await reasonOf(await wrong(from, '127.0.0.1', 'a@example.test'))).toBe('wait');
    expect(await reasonOf(await wrong(from, '127.0.0.1', 'b@example.test'))).toBe('wrong-password');
  });
});

describe('an open event stream asks the gate again', () => {
  it('ends for a device when the password is changed or switched off, never for the PC', async () => {
    const { from, deps, state, guards } = await gateWorld();
    const token = 'device-token';
    await deps.sessions.add(token, fingerprintOf(state.hash ?? ''));
    const cookie = `${DEVICE_COOKIE}=${token}`;
    await from('192.168.1.77', '/stream', { headers: { cookie } });
    await from('192.168.1.5', '/stream');
    const [device, pc] = guards;
    expect(device?.()).toBe(true);
    expect(pc?.()).toBe(true);
    state.hash = await hashPassword('another-password');
    expect(device?.()).toBe(false);
    expect(pc?.()).toBe(true);
    state.hash = undefined;
    expect(device?.()).toBe(false);
    expect(pc?.()).toBe(true);
  });

  it('is shut for a device that opened the stream before any password was set, once one is', async () => {
    const { from, state, guards } = await gateWorld();
    const set = state.hash;
    state.hash = undefined;
    await from('192.168.1.77', '/stream');
    expect(guards[0]?.()).toBe(true);
    state.hash = set;
    expect(guards[0]?.()).toBe(false);
  });
});

describe('what is open without a session', () => {
  it('is the unlock call by POST only', () => {
    expect(isOpenPath('POST', '/access/unlock')).toBe(true);
    expect(isOpenPath('GET', '/access/unlock')).toBe(false);
  });

  it("is health, the front page, the status call, the root, the check page and the SPA's files, by GET and HEAD only", () => {
    for (const path of [
      '/health',
      '/',
      '/access/status',
      '/app',
      '/ca.crt',
      '/check',
      '/check/sw.js',
      '/app/',
      '/app/assets/index-1.js',
    ]) {
      expect(isOpenPath('GET', path), path).toBe(true);
      expect(isOpenPath('HEAD', path), path).toBe(true);
      expect(isOpenPath('POST', path), path).toBe(false);
    }
  });

  it('is nothing else: the API, the files, the previews, the pictures, unknown paths', () => {
    for (const path of [
      '/rpc/events',
      '/files/frm_0000000001',
      '/assets/ast_0000000001',
      '/jobs/job_0000000001/preview',
      '/hub/images/abc',
      '/application',
      '/no/such/route',
    ]) {
      expect(isOpenPath('GET', path), path).toBe(false);
    }
  });

  it("does not let a path climb out of the SPA's folder", () => {
    expect(isOpenPath('GET', '/app/../files/frm_0000000001')).toBe(false);
    expect(isOpenPath('GET', '/app/%2e%2e/files/frm_0000000001')).toBe(false);
  });
});
