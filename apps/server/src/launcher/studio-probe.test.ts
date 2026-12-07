import { createServer } from 'node:http';

import { afterEach, describe, expect, it } from 'vitest';

import { httpStudioProbe } from './studio-probe.ts';

import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let server: Server | undefined;

const closeServer = async (): Promise<void> => {
  const closing = server;
  server = undefined;
  if (closing !== undefined) {
    await new Promise<void>((done) => {
      closing.close(() => {
        done();
      });
      closing.closeAllConnections();
    });
  }
};
afterEach(closeServer);

/** A loopback server (ephemeral port) answering every request with `status` and `body`. */
const answering = async (status: number, body: string): Promise<string> => {
  server = createServer((_request, response) => {
    response.writeHead(status, { 'content-type': 'text/plain' });
    response.end(body);
  });
  await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
};

describe('httpStudioProbe.health', () => {
  it('tells our 503 "starting" from another program', async () => {
    expect(await httpStudioProbe(await answering(503, 'starting')).health()).toEqual({
      kind: 'starting',
    });
    await closeServer();
    expect(await httpStudioProbe(await answering(503, 'overloaded')).health()).toEqual({
      kind: 'foreign',
      status: 503,
    });
  });

  it('reads the /health of a server older than 6.1b (no build) as ours', async () => {
    const legacy = { ok: true, version: '0.0.0', pid: 12 };
    expect(await httpStudioProbe(await answering(200, JSON.stringify(legacy))).health()).toEqual({
      kind: 'ours',
      health: legacy,
    });
  });

  it('reads our /health, a foreign answer, and nothing', async () => {
    const health = { ok: true, version: '0.0.0', build: 'dev', pid: 12 };
    expect(await httpStudioProbe(await answering(200, JSON.stringify(health))).health()).toEqual({
      kind: 'ours',
      health,
    });
    await closeServer();
    expect(await httpStudioProbe(await answering(404, 'nope')).health()).toEqual({
      kind: 'foreign',
      status: 404,
    });
    const url = await answering(200, '{}');
    await closeServer();
    expect(await httpStudioProbe(url).health()).toEqual({ kind: 'none' });
  });
});
