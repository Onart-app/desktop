import { createServer } from 'node:http';

import { afterEach, describe, expect, it } from 'vitest';

import { freeLocalPort } from './fake-llama-launch.ts';
import { makeLlamaProbe } from './llama-probe.ts';

import type { RequestListener, Server } from 'node:http';

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => {
      server.close(() => {
        done();
      });
    });
  }
});

/** A server on a free port that answers every request with `handler`. */
const serve = async (handler: RequestListener): Promise<number> => {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', done);
  });
  const address = server.address();
  return typeof address === 'object' && address !== null ? address.port : 0;
};

describe('makeLlamaProbe', () => {
  it('reads 200 as ready, 503 as loading, other statuses as down', async () => {
    let status = 503;
    const port = await serve((_request, response) => {
      response.writeHead(status, { 'content-type': 'application/json' }).end('{"status":"x"}');
    });
    const probe = makeLlamaProbe();

    expect(await probe.health(port)).toBe('loading');
    status = 200;
    expect(await probe.health(port)).toBe('ready');
    status = 500;
    expect(await probe.health(port)).toBe('down');
    status = 302;
    expect(await probe.health(port)).toBe('down');
  });

  it('asks /health on 127.0.0.1', async () => {
    const seen: string[] = [];
    const port = await serve((request, response) => {
      seen.push(`${request.method ?? ''} ${request.url ?? ''} ${request.headers.host ?? ''}`);
      response.writeHead(200).end();
    });

    await makeLlamaProbe().health(port);

    expect(seen).toEqual([`GET /health 127.0.0.1:${String(port)}`]);
  });

  it('answers down, never an error, for a refused connection, a silent server and an abort', async () => {
    const closed = await freeLocalPort();
    const silent = await serve(() => undefined);

    expect(await makeLlamaProbe().health(closed)).toBe('down');
    expect(await makeLlamaProbe({ timeoutMs: 50 }).health(silent)).toBe('down');
    expect(await makeLlamaProbe().health(silent, AbortSignal.abort())).toBe('down');
  });
});
