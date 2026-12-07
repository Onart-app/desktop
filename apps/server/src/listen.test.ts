import { createServer } from 'node:http';

import { afterEach, describe, expect, it } from 'vitest';

import { listen, LOOPBACK } from './listen.ts';

import type { Server } from 'node:http';

// Only loopback is ever bound below: a non-loopback bind would make Windows Firewall ask the user.
describe('listen', () => {
  const servers: Server[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  });
  const newServer = (): Server => {
    const server = createServer();
    servers.push(server);
    return server;
  };

  it('binds loopback by default and tells the port the OS picked for 0', async () => {
    const server = newServer();
    const port = await listen(server, 0);
    expect(port).toBeGreaterThan(0);
    expect(server.address()).toMatchObject({ address: LOOPBACK, port });
  });

  it('refuses a port of the Figma plugin range before it binds anything', async () => {
    const server = newServer();
    await expect(listen(server, 9225, LOOPBACK)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(server.listening).toBe(false);
  });

  it('refuses a llama-server port naming that range, not the Figma one', async () => {
    const server = newServer();
    await expect(listen(server, 9251, LOOPBACK)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: expect.stringContaining('9250–9254') as unknown,
    });
    expect(server.listening).toBe(false);
  });

  it('answers a busy port with a CONFLICT that points at the setting', async () => {
    const first = newServer();
    const port = await listen(first, 0);
    const failure = listen(newServer(), port, LOOPBACK);
    await expect(failure).rejects.toMatchObject({ code: 'CONFLICT', details: { port } });
    await expect(failure).rejects.toThrow(/is busy.*network\.port/);
  });
});
