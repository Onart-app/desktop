import { request } from 'node:http';

import type { IncomingMessage } from 'node:http';

import { afterEach, describe, expect, it } from 'vitest';

import { createAgentHttp, MAX_BODY_BYTES, sameSecret } from './http.ts';
import { fail, ok } from './respond.ts';

import type { AgentHttp, Refusal } from './http.ts';
import type { AgentRequest } from './types.ts';

const TOKEN = 't'.repeat(40);
const OWNER = 'o'.repeat(40);

/** What a request looked like when it reached the routes. */
const seen: AgentRequest[] = [];
const servers: AgentHttp[] = [];

const start = async (): Promise<{ readonly port: number; readonly http: AgentHttp }> => {
  seen.length = 0;
  const http = createAgentHttp({
    token: TOKEN,
    ownerToken: OWNER,
    isPublic: (method, path) => method === 'GET' && path === '/health',
    dispatch: (req) => {
      seen.push(req);
      if (req.path === '/missing') return Promise.resolve(fail(404, 'not-found', 'no route'));
      if (req.path === '/shot') {
        return Promise.resolve({
          status: 200,
          contentType: 'image/png',
          body: new Uint8Array([1, 2, 3]),
          headers: { 'x-scale': '1' },
        });
      }
      return Promise.resolve(ok({ path: req.path }));
    },
  });
  servers.push(http);
  return { port: await http.listen(0), http };
};

afterEach(async () => {
  await Promise.all(servers.splice(0).map((http) => http.close()));
});

interface Answer {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
  readonly bytes: Buffer;
}

interface SendOptions {
  readonly method?: string;
  readonly path?: string;
  readonly headers?: Record<string, string | undefined>;
  readonly body?: string | Buffer;
  readonly host?: string | false;
}

/** The headers to send: the given ones that are set, and the Host the test wants (none: Node's own). */
const headersFor = (options: SendOptions): Record<string, string> => {
  const given = Object.entries(options.headers ?? {}).filter(([, value]) => value !== undefined);
  const headers = Object.fromEntries(given) as Record<string, string>;
  return options.host === undefined || options.host === false
    ? headers
    : { ...headers, host: options.host };
};

const collect = (res: IncomingMessage, resolve: (answer: Answer) => void): void => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => {
    const bytes = Buffer.concat(chunks);
    const status = res.statusCode ?? 0;
    resolve({ status, headers: res.headers, body: bytes.toString('utf8'), bytes });
  });
};

/** A raw HTTP request, so the test controls Host, Origin and the body exactly. */
const send = (port: number, options: SendOptions = {}): Promise<Answer> =>
  new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method: options.method ?? 'GET',
        path: options.path ?? '/health',
        headers: headersFor(options),
        setHost: options.host === undefined,
      },
      (res) => {
        collect(res, resolve);
      },
    );
    req.on('error', reject);
    req.end(options.body);
  });

const withToken = { 'x-onart-agent-token': TOKEN };
const code = (answer: Answer): unknown =>
  (JSON.parse(answer.body) as { error?: { code?: string } }).error?.code;

describe('the refusals the transport reports', () => {
  const startReporting = async (): Promise<{ port: number; reported: Refusal[] }> => {
    const reported: Refusal[] = [];
    const http = createAgentHttp({
      token: TOKEN,
      isPublic: (method, path) => method === 'GET' && path === '/health',
      dispatch: (req) =>
        Promise.resolve(
          req.path === '/missing' ? fail(404, 'not-found', 'no route') : ok({ path: req.path }),
        ),
      onRefusal: (refusal) => reported.push(refusal),
    });
    servers.push(http);
    return { port: await http.listen(0), reported };
  };

  it('reports every answer of status 400 or more with its method, path, status, code and caller, and nothing else', async () => {
    const { port, reported } = await startReporting();
    await send(port, { path: '/logs?secret=1' });
    await send(port, {
      path: '/missing?x=1',
      headers: { ...withToken, 'x-onart-agent': 'tester' },
    });
    await send(port, { method: 'POST', path: '/act', headers: withToken, body: '{bad' });
    await send(port, { path: '/health', host: 'evil.example' });
    await send(port, { path: '/health', headers: { origin: 'http://evil.example' } });
    expect(reported).toEqual([
      { method: 'GET', path: '/logs', status: 401, code: 'token', caller: undefined },
      { method: 'GET', path: '/missing', status: 404, code: 'not-found', caller: 'tester' },
      { method: 'POST', path: '/act', status: 400, code: 'bad-request', caller: undefined },
      { method: 'GET', path: '/health', status: 403, code: 'host', caller: undefined },
      { method: 'GET', path: '/health', status: 403, code: 'origin', caller: undefined },
    ]);
    expect(JSON.stringify(reported)).not.toContain(TOKEN);
  });

  it('reports an oversized body and says nothing for a good answer', async () => {
    const { port, reported } = await startReporting();
    await send(port, { path: '/health' });
    await send(port, { path: '/logs', headers: withToken });
    expect(reported).toEqual([]);
    await send(port, {
      method: 'POST',
      path: '/act',
      headers: withToken,
      body: Buffer.alloc(MAX_BODY_BYTES + 1, 97),
    });
    expect(reported).toMatchObject([{ status: 413, code: 'too-large' }]);
  });
});

describe('the agent transport', () => {
  it('listens on 127.0.0.1 only', async () => {
    const { port } = await start();
    expect(port).toBeGreaterThan(0);
    const answer = await send(port, { path: '/health' });
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual({ ok: true, path: '/health' });
  });

  it('answers GET /health with no token, and every other route 401 without a valid one', async () => {
    const { port } = await start();
    expect((await send(port, { path: '/health' })).status).toBe(200);
    for (const headers of [
      {},
      { 'x-onart-agent-token': 'wrong' },
      { 'x-onart-agent-token': '' },
      { 'x-onart-agent-token': TOKEN + 'x' },
    ]) {
      const answer = await send(port, { path: '/logs', headers });
      expect([headers, answer.status, code(answer)]).toEqual([headers, 401, 'token']);
    }
    expect(seen.map((req) => req.path)).toEqual(['/health']);
    expect((await send(port, { path: '/logs', headers: withToken })).status).toBe(200);
  });

  it('does not let a route but GET /health go without a token (a POST /health is not public)', async () => {
    const { port } = await start();
    const answer = await send(port, { method: 'POST', path: '/health', body: '{}' });
    expect(answer.status).toBe(401);
  });

  it('refuses a foreign Host (DNS rebinding), also on /health', async () => {
    const { port } = await start();
    for (const host of [
      'evil.example',
      `evil.example:${String(port)}`,
      '127.0.0.1',
      `127.0.0.1:${String(port + 1)}`,
      `0.0.0.0:${String(port)}`,
    ]) {
      const answer = await send(port, { path: '/health', host, headers: withToken });
      expect([host, answer.status, code(answer)]).toEqual([host, 403, 'host']);
    }
    expect((await send(port, { path: '/health', host: `localhost:${String(port)}` })).status).toBe(
      200,
    );
    expect((await send(port, { path: '/health', host: `127.0.0.1:${String(port)}` })).status).toBe(
      200,
    );
    expect(seen.length).toBe(2);
  });

  it('refuses any request with an Origin header, with no CORS headers on the answer', async () => {
    const { port } = await start();
    for (const origin of ['http://evil.example', 'null', 'http://127.0.0.1:9240']) {
      const answer = await send(port, { path: '/logs', headers: { ...withToken, origin } });
      expect([origin, answer.status, code(answer)]).toEqual([origin, 403, 'origin']);
      expect(
        Object.keys(answer.headers).filter((name) => name.startsWith('access-control')),
      ).toEqual([]);
    }
    // A CORS preflight carries Origin too, so it is refused as well and never answered with allow headers.
    const preflight = await send(port, {
      method: 'OPTIONS',
      path: '/eval',
      headers: {
        origin: 'http://evil.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'x-onart-agent-token',
      },
    });
    expect(preflight.status).toBe(403);
    expect(
      Object.keys(preflight.headers).filter((name) => name.startsWith('access-control')),
    ).toEqual([]);
    expect(seen).toEqual([]);
  });

  it('parses the JSON body, the query, the caller and the owner token for the routes', async () => {
    const { port } = await start();
    await send(port, {
      method: 'POST',
      path: '/eval?x=1&y=two',
      headers: {
        ...withToken,
        'x-onart-agent': 'tester',
        'x-onart-agent-owner': OWNER,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ code: 'return 1' }),
    });
    await send(port, { path: '/logs', headers: { ...withToken, 'x-onart-agent-owner': 'nope' } });
    const [first, second] = seen;
    expect(first).toMatchObject({
      method: 'POST',
      path: '/eval',
      body: { code: 'return 1' },
      caller: 'tester',
      owner: true,
    });
    expect(first?.query.get('y')).toBe('two');
    expect(second).toMatchObject({ caller: undefined, owner: false, body: undefined });
  });

  it('answers 400 for a body that is not JSON, before the routes see it', async () => {
    const { port } = await start();
    const answer = await send(port, {
      method: 'POST',
      path: '/eval',
      headers: withToken,
      body: '{"code": ',
    });
    expect([answer.status, code(answer)]).toEqual([400, 'bad-request']);
    expect(seen).toEqual([]);
  });

  it('answers 413 for a body larger than 1 MiB, and takes one of exactly 1 MiB', async () => {
    const { port } = await start();
    const big = await send(port, {
      method: 'POST',
      path: '/eval',
      headers: withToken,
      body: Buffer.alloc(MAX_BODY_BYTES + 1, 0x20),
    });
    expect([big.status, code(big)]).toEqual([413, 'too-large']);
    expect(seen).toEqual([]);

    const exact = Buffer.concat([
      Buffer.from('"'),
      Buffer.alloc(MAX_BODY_BYTES - 2, 0x61),
      Buffer.from('"'),
    ]);
    const fits = await send(port, {
      method: 'POST',
      path: '/eval',
      headers: withToken,
      body: exact,
    });
    expect(fits.status).toBe(200);
    expect(seen).toHaveLength(1);
  });

  it('keeps serving after an oversized body', async () => {
    const { port } = await start();
    await send(port, {
      method: 'POST',
      path: '/eval',
      headers: withToken,
      body: Buffer.alloc(MAX_BODY_BYTES + 10, 0x20),
    });
    expect((await send(port, { path: '/health' })).status).toBe(200);
  });

  it("writes the route's status, headers and bytes (a PNG), with no caching", async () => {
    const { port } = await start();
    const answer = await send(port, { path: '/shot', headers: withToken });
    expect(answer.status).toBe(200);
    expect(answer.headers['content-type']).toBe('image/png');
    expect(answer.headers['x-scale']).toBe('1');
    expect(answer.headers['cache-control']).toBe('no-store');
    expect([...answer.bytes]).toEqual([1, 2, 3]);

    const missing = await send(port, { path: '/missing', headers: withToken });
    expect([missing.status, code(missing)]).toEqual([404, 'not-found']);
    expect(missing.headers['content-type']).toContain('application/json');
  });

  it('answers 500 when the routes throw, without the stack', async () => {
    const http = createAgentHttp({
      token: TOKEN,
      isPublic: () => true,
      dispatch: () => Promise.reject(new Error('kaboom')),
    });
    servers.push(http);
    const port = await http.listen(0);
    const answer = await send(port, { path: '/health' });
    expect([answer.status, code(answer)]).toEqual([500, 'internal']);
  });

  it('records when the last authorized request came', async () => {
    const { port, http } = await start();
    expect(http.lastRequestAt()).toBe(0);
    await send(port, { path: '/health' });
    await send(port, { path: '/logs' });
    expect(http.lastRequestAt()).toBe(0);
    await send(port, { path: '/logs', headers: withToken });
    expect(http.lastRequestAt()).toBeGreaterThan(0);
  });

  it('refuses to listen on a port that is taken', async () => {
    const { port } = await start();
    const second = createAgentHttp({
      token: TOKEN,
      isPublic: () => true,
      dispatch: () => Promise.resolve(ok()),
    });
    await expect(second.listen(port)).rejects.toThrow(/EADDRINUSE/);
  });
});

describe('sameSecret', () => {
  it('is true only for equal secrets, and false when either is missing', () => {
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abc', 'abd')).toBe(false);
    expect(sameSecret('abc', 'abcd')).toBe(false);
    expect(sameSecret(undefined, 'abc')).toBe(false);
    expect(sameSecret('abc', undefined)).toBe(false);
    expect(sameSecret(undefined, undefined)).toBe(false);
  });
});
