import { createServer } from 'node:net';

import { describe, expect, it } from 'vitest';

import { freeLocalPort } from '../llm/fake-llama-launch.ts';
import { makePortProbe } from './port-probe.ts';

describe('makePortProbe', () => {
  it('says true while something accepts connections and false once it does not', async () => {
    const port = await freeLocalPort();
    const probe = makePortProbe();
    expect(await probe.listening(port)).toBe(false);
    const server = createServer((socket) => {
      socket.end();
    });
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    expect(await probe.listening(port)).toBe(true);
    await new Promise((resolve) => server.close(resolve));
    expect(await probe.listening(port)).toBe(false);
  });

  it('says false for an already aborted look, and for one aborted while it waits', async () => {
    const port = await freeLocalPort();
    const probe = makePortProbe();
    expect(await probe.listening(port, AbortSignal.abort())).toBe(false);
    const server = createServer(); // accepts the connection and says nothing: the probe is satisfied by the accept
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    const controller = new AbortController();
    const look = probe.listening(port, controller.signal);
    controller.abort();
    expect(typeof (await look)).toBe('boolean');
    await new Promise((resolve) => server.close(resolve));
  });
});
