import { createSocket } from 'node:dgram';
import { createServer } from 'node:net';

import { describe, expect, it } from 'vitest';

import '../testing/loopback-guard.ts';

/** The setup file `vitest.config.ts` gives every Node project is in force in this one. */
describe('the loopback guard of the tests', () => {
  it.each([
    ['no host', () => createServer().listen(0)],
    ['no argument', () => createServer().listen()],
    ['every interface', () => createServer().listen(0, '0.0.0.0')],
    ['IPv6 every interface', () => createServer().listen({ port: 0, host: '::' })],
    ['a LAN address', () => createServer().listen(0, '192.168.1.5')],
    ['a UDP socket without a host', () => createSocket('udp4').bind(0)],
  ])('refuses a bind to %s', (_name, bind) => {
    expect(() => {
      bind();
    }).toThrow(/loopback only/);
  });

  it('lets a loopback bind through, TCP and UDP', async () => {
    const server = createServer();
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    expect(server.address()).toMatchObject({ address: '127.0.0.1' });
    await new Promise<void>((done) =>
      server.close(() => {
        done();
      }),
    );
    const socket = createSocket('udp4');
    await new Promise<void>((done) => socket.bind(0, '127.0.0.1', done));
    expect(socket.address().address).toBe('127.0.0.1');
    socket.close();
  });
});
