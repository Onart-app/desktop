import { createServer } from 'node:http';

import { afterEach, describe, expect, it } from 'vitest';

import { fetchHealthPort } from './health-probe.ts';

import type { Server } from 'node:http';

const servers: Server[] = [];

/** A fake server on a free port that answers every request with `status` and `body`; returns its origin. */
const serve = async (status: number, body: string): Promise<string> => {
  const created = createServer((_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(body);
  });
  servers.push(created);
  await new Promise<void>((resolve) => created.listen(0, '127.0.0.1', resolve));
  const address = created.address();
  return `http://127.0.0.1:${typeof address === 'object' && address !== null ? String(address.port) : '0'}`;
};

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
      server.closeAllConnections();
    });
  }
});

const HEALTH = { ok: true, version: '1.0.0', build: '1.0.0+x', pid: 77 };

describe('fetchHealthPort', () => {
  it('reads the Health of an Onart server', async () => {
    const origin = await serve(200, JSON.stringify(HEALTH));
    expect(await fetchHealthPort(() => origin).check()).toEqual(HEALTH);
  });

  it('reads a server without a build id (older than 6.1b) as Onart; the lifecycle shows it as a mismatch', async () => {
    const legacy = { ok: true, version: '1.0.0', pid: 77 };
    const origin = await serve(200, JSON.stringify(legacy));
    expect(await fetchHealthPort(() => origin).check()).toEqual(legacy);
  });

  it('reads a 503 «starting» and another program’s page as no answer', async () => {
    const starting = await serve(503, 'starting');
    const router = await serve(200, '<html>router</html>');
    const missing = await serve(404, JSON.stringify(HEALTH));
    expect(await fetchHealthPort(() => starting).check()).toBeUndefined();
    expect(await fetchHealthPort(() => router).check()).toBeUndefined();
    expect(await fetchHealthPort(() => missing).check()).toBeUndefined();
  });

  it('reads the origin at each call, so a new port is followed', async () => {
    const first = await serve(404, 'no');
    const second = await serve(200, JSON.stringify(HEALTH));
    let origin = first;
    const port = fetchHealthPort(() => origin);
    expect(await port.check()).toBeUndefined();
    origin = second;
    expect(await port.check()).toEqual(HEALTH);
  });

  it('reads a closed port as no answer', async () => {
    const origin = await serve(200, JSON.stringify(HEALTH));
    for (const server of servers.splice(0)) {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
    expect(await fetchHealthPort(() => origin).check()).toBeUndefined();
  });
});
