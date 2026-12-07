import { describe, expect, it } from 'vitest';

import { authored, callerOf, isLoopbackPeer, llmAuthorOf, peerOf } from './remote-guard.ts';

const request = (headers: Record<string, string>) => ({
  header: (name: string) => headers[name.toLowerCase()],
});

describe('isLoopbackPeer', () => {
  it.each(['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1'])('%s is this PC', (address) => {
    expect(isLoopbackPeer(address)).toBe(true);
  });

  it.each([
    undefined,
    '',
    '192.168.1.20',
    '::ffff:192.168.1.20',
    '10.0.0.4',
    '1127.0.0.1',
    'fe80::1',
  ])('%s is not', (address) => {
    expect(isLoopbackPeer(address)).toBe(false);
  });
});

describe('peerOf', () => {
  it("reads the address of the Node request's socket", () => {
    expect(peerOf({ incoming: { socket: { remoteAddress: '192.168.1.20' } } })).toBe(
      '192.168.1.20',
    );
  });

  it.each([undefined, null, {}, { incoming: undefined }, { incoming: {} }, 'x'])(
    'has none in %j',
    (env) => {
      expect(peerOf(env)).toBeUndefined();
    },
  );
});

describe('callerOf', () => {
  const local = { host: '127.0.0.1:9240' };

  it('is local for a loopback Host from a loopback peer', () => {
    expect(callerOf(request(local), '127.0.0.1')).toMatchObject({
      remote: false,
      user: undefined,
      client: undefined,
      side: 'normal',
    });
  });

  it('is remote for a Host that is not loopback (the phone by the PC address)', () => {
    expect(callerOf(request({ host: '192.168.1.20:9240' }), '127.0.0.1').remote).toBe(true);
    expect(callerOf(request({ host: '192.168.1.20:9240' }), '192.168.1.5').remote).toBe(true);
  });

  it('is remote when the connection is not from this PC, whatever Host it forges', () => {
    expect(callerOf(request(local), '192.168.1.5').remote).toBe(true);
    expect(callerOf(request(local), undefined).remote).toBe(true);
  });

  it('is remote with a Tailscale login, and names the user', () => {
    expect(
      callerOf(request({ ...local, 'tailscale-user-login': 'me@example.test' }), '::1'),
    ).toMatchObject({ remote: true, user: 'me@example.test', client: undefined });
    expect(callerOf(request({ ...local, 'tailscale-user-login': ' ' }), '::1')).toMatchObject({
      remote: false,
      user: undefined,
      client: undefined,
    });
  });
});

describe('the side header', () => {
  const local = { host: '127.0.0.1:9240' };
  const sideOf = (headers: Record<string, string>) =>
    callerOf(request({ ...local, ...headers }), '127.0.0.1').side;

  it('puts only the user’s own client on the session side; an agent, or no client, is always normal', () => {
    expect(sideOf({ 'x-onart-client': 'web', 'x-onart-side': 'session' })).toBe('session');
    expect(sideOf({ 'x-onart-client': 'web' })).toBe('normal');
    expect(sideOf({ 'x-onart-client': 'cli', 'x-onart-side': 'session' })).toBe('normal');
    expect(sideOf({ 'x-onart-side': 'session' })).toBe('normal');
  });
});

describe('the client header and llmAuthorOf', () => {
  const local = { host: '127.0.0.1:9240' };

  it('names the client, and an empty header counts as none', () => {
    expect(callerOf(request({ ...local, 'x-onart-client': 'web' }), '127.0.0.1').client).toBe(
      'web',
    );
    expect(callerOf(request({ ...local, 'x-onart-client': ' ' }), '127.0.0.1').client).toBe(
      undefined,
    );
  });

  it('calls the SPA the user (also from the phone) and every other client, or none, an agent', () => {
    const asked = (headers: Record<string, string>, peer = '127.0.0.1') =>
      llmAuthorOf(callerOf(request({ ...local, ...headers }), peer));
    expect(asked({ 'x-onart-client': 'web' })).toBe('user');
    expect(asked({ 'x-onart-client': 'web', host: '192.168.1.20:9240' }, '192.168.1.5')).toBe(
      'user',
    );
    expect(asked({ 'x-onart-client': 'cli' })).toBe('agent');
    expect(asked({ 'x-onart-client': 'mcp' })).toBe('agent');
    expect(asked({})).toBe('agent');
    expect(llmAuthorOf(undefined)).toBe('agent');
  });
});

describe('authored', () => {
  const stamped = (headers: Record<string, string>, given?: 'user' | `agent:${string}`) =>
    authored(
      given === undefined ? {} : { author: given },
      callerOf(request({ host: '127.0.0.1:9240', ...headers }), '127.0.0.1'),
    ).author;

  it('leaves an absent author to the core for the user’s own clients', () => {
    expect(stamped({ 'x-onart-client': 'web' })).toBeUndefined();
    expect(stamped({ 'x-onart-client': 'shell' })).toBeUndefined();
  });

  it('stamps an absent author as agent:<name> from the agent header, else the client, else agent', () => {
    expect(stamped({ 'x-onart-client': 'cli' })).toBe('agent:cli');
    expect(stamped({ 'x-onart-client': 'cli', 'x-onart-agent': 'Fern Bot' })).toBe(
      'agent:fern-bot',
    );
    expect(stamped({})).toBe('agent:agent');
    expect(authored<{ author?: 'user' | `agent:${string}` }>({}, undefined).author).toBe(
      'agent:agent',
    );
  });

  it('keeps an author the call names, whoever calls', () => {
    expect(stamped({ 'x-onart-client': 'cli' }, 'user')).toBe('user');
    expect(stamped({ 'x-onart-client': 'web' }, 'agent:fern')).toBe('agent:fern');
  });
});
