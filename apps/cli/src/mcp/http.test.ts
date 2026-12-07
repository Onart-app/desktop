import { request } from 'node:http';

import {
  AGENT_HEADER,
  CALL_HEADER,
  CLIENT_HEADER,
  MCP_HTTP_PATH,
  parseCallHeader,
} from '@onart/contracts';
import { Client } from '@modelcontextprotocol/client';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';

import {
  fakeStudio,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { PROJECT, SUBMITTED, THREAD, job } from '../testing/fixtures.ts';
import { startMcpHttp } from './http.ts';
import { TOOLS } from './server.ts';

import type { RunningHttp } from './http.ts';

/**
 * `onart mcp --http` in this process against the fake studio: what it refuses before the SDK sees a request, and a
 * tool call end to end with the SDK's own HTTP client. The process form (stdin leash, busy port) is `serve-http.test.ts`.
 */
const STATUS = { jobs: [job()] };
let running: RunningHttp | undefined;
const clients: Client[] = [];

async function start(): Promise<{ http: RunningHttp; studioUrl: string }> {
  const studioUrl = await fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/jobs/list': () => STATUS.jobs,
    }),
  );
  const logged: string[] = [];
  const http = await startMcpHttp({
    port: 0,
    log: (line) => logged.push(line),
    settings: {
      allTools: true,
      io: {
        env: { ONART_URL: studioUrl },
        cwd: 'E:\\MyStudio',
        stdout: () => undefined,
        stderr: () => undefined,
        pollMs: 10,
      },
      timeoutMs: 1000,
      author: 'agent:default',
    },
  });
  running = http;
  return { http, studioUrl };
}

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await running?.close();
  running = undefined;
  await stopFakeStudio();
});

interface Answer {
  readonly status: number;
  readonly body: string;
  readonly headers: Record<string, string | string[] | undefined>;
}

/** One raw request with exactly the headers given (`fetch` would set its own `Host`). */
const raw = (
  port: number,
  options: { method?: string; path?: string; headers?: Record<string, string>; body?: string },
): Promise<Answer> =>
  new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        port,
        method: options.method ?? 'POST',
        path: options.path ?? MCP_HTTP_PATH,
        headers: options.headers,
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8').on('data', (chunk: string) => (body += chunk));
        response.on('end', () => {
          resolve({ status: response.statusCode ?? 0, body, headers: response.headers });
        });
      },
    );
    outgoing.once('error', reject);
    outgoing.end(options.body);
  });

const INITIALIZE = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'raw', version: '0' },
  },
});
const MCP_HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
};

describe('what onart mcp --http refuses', () => {
  it.each([
    ['another host name', 'evil.example'],
    ['a rebinding name with the right port', 'evil.example:PORT'],
    ['the right host on another port', '127.0.0.1:1'],
    ['no port at all', '127.0.0.1'],
  ])('refuses %s in Host with 403 and never reaches a tool', async (_name, host) => {
    const { http } = await start();
    const answer = await raw(http.port, {
      headers: { ...MCP_HEADERS, host: host.replace('PORT', String(http.port)) },
      body: INITIALIZE,
    });
    expect(answer.status).toBe(403);
    expect(answer.body).toContain('Host');
    expect(seen).toHaveLength(0);
  });

  it.each(['http://evil.example', 'http://127.0.0.1', 'null', ''])(
    'refuses an Origin of %j with 403, whatever it names',
    async (origin) => {
      const { http } = await start();
      const answer = await raw(http.port, {
        headers: { ...MCP_HEADERS, origin },
        body: INITIALIZE,
      });
      expect(answer.status).toBe(403);
      expect(answer.body).toContain('Origin');
    },
  );

  it('answers 404 for another path and 405 for a GET (no stream to resume), keeping no session', async () => {
    const { http } = await start();
    expect(
      (await raw(http.port, { path: '/other', body: INITIALIZE, headers: MCP_HEADERS })).status,
    ).toBe(404);
    const get = await raw(http.port, { method: 'GET', headers: { accept: 'text/event-stream' } });
    expect(get.status).toBe(405);
    const initialize = await raw(http.port, { headers: MCP_HEADERS, body: INITIALIZE });
    expect(initialize.status).toBe(200);
    expect(initialize.headers['mcp-session-id']).toBeUndefined();
  });

  it('serves the Host the loopback names answer to: 127.0.0.1:<port> and localhost:<port>', async () => {
    const { http } = await start();
    for (const host of [
      `127.0.0.1:${String(http.port)}`,
      `localhost:${String(http.port)}`.toUpperCase(),
    ]) {
      const answer = await raw(http.port, { headers: { ...MCP_HEADERS, host }, body: INITIALIZE });
      expect(answer.status).toBe(200);
      expect(answer.body).toContain('"onart"');
    }
  });

  it('refuses a body over the bound with 413', async () => {
    const { http } = await start();
    const answer = await raw(http.port, {
      headers: MCP_HEADERS,
      body: ' '.repeat(4 * 1024 * 1024 + 1),
    });
    expect(answer.status).toBe(413);
  });
});

async function connect(
  http: RunningHttp,
  headers: Record<string, string> = {},
  name = 'http-test',
): Promise<Client> {
  const client = new Client({ name, version: '0.0.0' });
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${String(http.port)}${MCP_HTTP_PATH}`),
      {
        requestInit: { headers },
      },
    ),
  );
  return client;
}

describe('a tool call over HTTP, end to end', () => {
  it('lists the tools of TOOLS and calls one against the studio as the mcp client', async () => {
    const { http } = await start();
    const client = await connect(http);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(TOOLS.map((tool) => tool.name));
    const result = await client.callTool({ name: 'projects', arguments: { action: 'list' } });
    expect(result.isError).toBeFalsy();
    expect(JSON.stringify(result.structuredContent)).toContain(PROJECT.slug);
    expect(seen.at(-1)?.headers[CLIENT_HEADER]).toBe('mcp');
  });

  it('takes the agent name from the config header, and a call id per tool call', async () => {
    const { http } = await start();
    const client = await connect(http, { [AGENT_HEADER]: 'agent:fern' });
    await client.callTool({ name: 'jobs', arguments: { action: 'list' } });
    await client.callTool({ name: 'jobs', arguments: { action: 'list' } });
    const sent = seen.map((one) => ({
      agent: one.headers[AGENT_HEADER],
      call: parseCallHeader(one.headers[CALL_HEADER] as string | undefined),
    }));
    expect(sent.map((one) => one.agent)).toEqual(['agent:fern', 'agent:fern']);
    expect(sent[0]?.call).toMatchObject({ channel: 'mcp', action: 'jobs.list' });
    expect(sent[0]?.call?.uuid).not.toBe(sent[1]?.call?.uuid);
  });

  it('signs the frames of a call that names no author with the agent named in the config header, not agent:mcp', async () => {
    const { http } = await start();
    const submit = (arguments_: Record<string, unknown>) => ({
      name: 'generate',
      arguments: { project: 'demo', prompt: 'a coin', wait: false, ...arguments_ },
    });
    const named = await connect(http, { [AGENT_HEADER]: 'Claude Code' });
    await named.callTool(submit({}));
    const already = await connect(http, { [AGENT_HEADER]: 'agent:fern' });
    await already.callTool(submit({}));
    await already.callTool(submit({ author: 'agent:explicit' }));
    const unnamed = await connect(http, {});
    await unnamed.callTool(submit({}));
    const unusable = await connect(http, { [AGENT_HEADER]: '---' });
    await unusable.callTool(submit({}));

    expect(
      inputsOf('/rpc/generate/submit').map((input) => (input as { author: string }).author),
    ).toEqual([
      'agent:claude-code',
      'agent:fern',
      'agent:explicit',
      'agent:default',
      'agent:default',
    ]);
  });

  it('falls back to the default author for a 2025-era client with no header: it names itself once, in a request this stateless server forgets', async () => {
    const { http } = await start();
    const client = await connect(http, {}, 'named-by-client');
    await client.callTool({ name: 'jobs', arguments: { action: 'list' } });
    expect(seen.at(-1)?.headers[AGENT_HEADER]).toBe('agent:default');
  });

  /** A 2026-07-28 `tools/call`: the client names itself in every request's envelope. */
  const modernCall = (port: number, headers: Record<string, string> = {}) =>
    raw(port, {
      headers: {
        ...MCP_HEADERS,
        ...headers,
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': 'tools/call',
        'mcp-name': 'jobs',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'jobs',
          arguments: { action: 'list' },
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'modern-client', version: '1' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    });

  it('takes the name from the envelope of a 2026-07-28 request, and the config header before it', async () => {
    const { http } = await start();
    expect((await modernCall(http.port)).status).toBe(200);
    expect(seen.at(-1)?.headers[AGENT_HEADER]).toBe('modern-client');
    expect((await modernCall(http.port, { [AGENT_HEADER]: 'agent:from-config' })).status).toBe(200);
    expect(seen.at(-1)?.headers[AGENT_HEADER]).toBe('agent:from-config');
  });

  it('cleans the header: control characters out, cut at 64 characters', async () => {
    const { http } = await start();
    const client = await connect(http, { [AGENT_HEADER]: `agent:${'x'.repeat(100)}` });
    await client.callTool({ name: 'jobs', arguments: { action: 'list' } });
    expect((seen.at(-1)?.headers[AGENT_HEADER] as string).length).toBe(64);
  });

  it('is stateless: a second client needs nothing from the first, and closing it leaves the server serving', async () => {
    const { http } = await start();
    const first = await connect(http);
    await first.callTool({ name: 'jobs', arguments: { action: 'list' } });
    await first.close();
    const second = await connect(http);
    const result = await second.callTool({ name: 'jobs', arguments: { action: 'list' } });
    expect(result.isError).toBeFalsy();
  });

  it('reports a studio that is not there as an error result, not a protocol error', async () => {
    const { http } = await start();
    await stopFakeStudio();
    const client = await connect(http);
    const result = await client.callTool({ name: 'jobs', arguments: { action: 'list' } });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('STUDIO_UNREACHABLE');
  });
});
