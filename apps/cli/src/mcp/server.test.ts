import { readFileSync } from 'node:fs';

import { AGENT_HEADER, CALL_HEADER, CLIENT_HEADER, parseCallHeader } from '@onart/contracts';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fakeStudio,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { FRAME, PROJECT, SUBMITTED, THREAD, job } from '../testing/fixtures.ts';
import { TOOLS, buildServer } from './server.ts';

import type { McpSwitch } from './switch.ts';
import type { Connection, ServerSettings } from './server.ts';

/**
 * `buildServer` over an in-memory pair: what a call carries to the studio (the identity headers) and what the stdio door's
 * switch does to a call that starts or waits while it is off. The SDK client is the real one; the studio is the fake.
 */
const studio = (jobs: (call: number) => unknown = () => [job()]) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/jobs/list': (_input, call) => jobs(call),
      '/rpc/jobs/cancel': () => [],
      '/rpc/frames/get': () => FRAME,
    }),
  );

let clients: Client[] = [];

afterEach(async () => {
  await Promise.all(clients.map((client) => client.close()));
  clients = [];
  await stopFakeStudio();
});

async function connect(
  url: string,
  over: Partial<ServerSettings> = {},
  connection?: Connection,
): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = buildServer(
    {
      io: {
        env: { ONART_URL: url },
        cwd: 'E:\\MyStudio',
        stdout: () => undefined,
        stderr: () => undefined,
        pollMs: 10,
      },
      timeoutMs: 1000,
      author: 'agent:tester',
      ...over,
    },
    TOOLS,
    connection,
  );
  await server.connect(serverSide);
  const client = new Client({ name: 'inmem', version: '0.0.0' });
  clients.push(client);
  await client.connect(clientSide);
  return client;
}

/** The identity headers of the studio requests so far. */
const identities = () =>
  seen.map((request) => ({
    client: request.headers[CLIENT_HEADER],
    agent: request.headers[AGENT_HEADER] as string | undefined,
    call: request.headers[CALL_HEADER] as string | undefined,
  }));

const structured = (result: { structuredContent?: unknown }): Record<string, unknown> =>
  result.structuredContent as Record<string, unknown>;

describe('serverInfo', () => {
  it('reports the version of the app, the one the studio itself carries', async () => {
    const studioPackage = JSON.parse(
      readFileSync(new URL('../../../server/package.json', import.meta.url), 'utf8'),
    ) as { version: string };
    const client = await connect(await studio());
    expect(client.getServerVersion()?.version).toBe(studioPackage.version);
  });
});

describe('the identity headers of a tool call', () => {
  it('sends the tool and its action as the call, the author as the agent, one id per call', async () => {
    const client = await connect(await studio());
    await client.callTool({ name: 'jobs', arguments: { action: 'list' } });
    await client.callTool({ name: 'jobs', arguments: { action: 'list' } });
    const [first, second] = identities();
    expect(first).toMatchObject({ client: 'mcp', agent: 'agent:tester' });
    const [one, two] = [parseCallHeader(first?.call), parseCallHeader(second?.call)];
    expect(one).toMatchObject({ channel: 'mcp', action: 'jobs.list' });
    expect(one?.uuid).not.toBe(two?.uuid);
  });

  it('names a tool without an action by the tool alone', async () => {
    const client = await connect(await studio());
    await client.callTool({ name: 'models', arguments: {} });
    expect(parseCallHeader(identities()[0]?.call)).toMatchObject({
      channel: 'mcp',
      action: 'models',
    });
  });

  it('keeps a waiting generate one call: the submit and every poll carry the same id', async () => {
    const client = await connect(
      await studio((call) => (call < 3 ? [job({ state: 'running' })] : [job()])),
    );
    const result = await client.callTool({
      name: 'generate',
      arguments: { prompt: 'a coin', project: 'demo' },
    });
    expect(structured(result)).toMatchObject({ status: 'done' });
    const calls = new Set(identities().map((one) => one.call));
    expect(identities().length).toBeGreaterThan(3);
    expect(calls.size).toBe(1);
    expect(parseCallHeader([...calls][0])).toMatchObject({ channel: 'mcp', action: 'generate' });
  });

  it('prefers the name the connection brings (the header of an HTTP client config) to the default author', async () => {
    const client = await connect(await studio(), {}, { agent: 'agent:from-config' });
    await client.callTool({ name: 'jobs', arguments: { action: 'list' } });
    expect(identities()[0]?.agent).toBe('agent:from-config');
  });
});

/** A switch the test flips. */
const switchFor = (offAfterCalls: number): McpSwitch & { looks: () => number } => {
  let looks = 0;
  return {
    isOff: () => {
      looks += 1;
      return Promise.resolve(looks > offAfterCalls);
    },
    looks: () => looks,
  };
};

describe('the switch of the stdio door', () => {
  it('serves a call while the switch is on, looking before it', async () => {
    const gate = switchFor(Infinity);
    const onSwitchOff = vi.fn();
    const client = await connect(await studio(), { gate, onSwitchOff, switchPollMs: 5000 });
    const result = await client.callTool({ name: 'jobs', arguments: { action: 'list' } });
    expect(result.isError).toBeFalsy();
    expect(gate.looks()).toBe(1);
    expect(onSwitchOff).not.toHaveBeenCalled();
  });

  it('refuses a call that starts with the switch off: FORBIDDEN, the studio never asked, the session ends', async () => {
    const onSwitchOff = vi.fn();
    const client = await connect(await studio(), { gate: switchFor(0), onSwitchOff });
    const result = await client.callTool({ name: 'jobs', arguments: { action: 'list' } });
    expect(result.isError).toBe(true);
    expect(structured(result)).toMatchObject({
      error: { code: 'FORBIDDEN', details: { mcpOff: true } },
    });
    expect(JSON.stringify(result.content)).toContain('Settings → Agent');
    expect(JSON.stringify(result.content)).toContain('do not retry');
    expect(seen).toHaveLength(0);
    expect(onSwitchOff).toHaveBeenCalled();
  });

  it('ends a long wait at once when the switch goes off, and never cancels the jobs', async () => {
    // on until the job reached the studio, off after: the background poll races the call's own look, so a count of
    // looks would decide it by timing
    const onSwitchOff = vi.fn();
    const offAfterSubmit: McpSwitch = {
      isOff: () => Promise.resolve(inputsOf('/rpc/generate/submit').length > 0),
    };
    const client = await connect(await studio(() => [job({ state: 'running' })]), {
      gate: offAfterSubmit,
      switchPollMs: 20,
      onSwitchOff,
    });
    // a wait the switch did not end would run its 60 s, past vitest's own timeout: no clock is read here
    const result = await client.callTool({
      name: 'generate',
      arguments: { prompt: 'a coin', project: 'demo', wait_timeout_s: 60 },
    });
    expect(result.isError).toBe(true);
    expect(structured(result)).toMatchObject({
      error: { code: 'FORBIDDEN', details: { mcpOff: true } },
    });
    expect(JSON.stringify(result.content)).toContain('switched off');
    expect(JSON.stringify(result.content)).toContain('keep running');
    expect(inputsOf('/rpc/generate/submit')).toHaveLength(1);
    expect(inputsOf('/rpc/jobs/cancel')).toHaveLength(0);
    expect(onSwitchOff).toHaveBeenCalled();
  });
});

describe('the one tool', () => {
  it('is what a server offers by default: onart, a description of at most 30 words and no instructions', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const url = await fakeStudio(studioRoutes({ '/rpc/system/status': () => ({ ok: true }) }));
    const server = buildServer({
      io: {
        env: { ONART_URL: url },
        cwd: 'E:\\MyStudio',
        stdout: () => undefined,
        stderr: () => undefined,
      },
      timeoutMs: 1000,
      author: 'agent:tester',
    });
    await server.connect(serverSide);
    const client = new Client({ name: 'inmem', version: '0.0.0' });
    clients.push(client);
    await client.connect(clientSide);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(['onart']);
    expect((tools[0]?.description ?? '').split(/\s+/).length).toBeLessThanOrEqual(30);
    expect(client.getInstructions()).toBeUndefined();
    const help = await client.callTool({ name: 'onart', arguments: { command: 'project' } });
    expect(help.isError).not.toBe(true);
    expect(JSON.stringify(help.content)).toContain('onart project <sub>');
  });

  it('signs a command with no --author as the MCP door, in the call log as in the author field', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const url = await studio();
    const server = buildServer({
      io: {
        env: { ONART_URL: url },
        cwd: 'E:\\MyStudio',
        stdout: () => undefined,
        stderr: () => undefined,
      },
      timeoutMs: 1000,
      author: 'agent:tester',
    });
    await server.connect(serverSide);
    const client = new Client({ name: 'inmem', version: '0.0.0' });
    clients.push(client);
    await client.connect(clientSide);
    const answer = await client.callTool({ name: 'onart', arguments: { command: 'jobs' } });
    expect(answer.isError).not.toBe(true);
    const last = seen.at(-1);
    expect(last?.headers[AGENT_HEADER]).toBe('agent:tester');
    expect(parseCallHeader(last?.headers[CALL_HEADER] as string | undefined)).toMatchObject({
      channel: 'mcp',
    });
  });

  it('never lets a command read stdin, which carries the MCP session', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const url = await fakeStudio(studioRoutes({}));
    const readStdin = vi.fn(() => Promise.resolve('stolen'));
    const server = buildServer({
      io: {
        env: { ONART_URL: url },
        cwd: 'E:\\MyStudio',
        stdout: () => undefined,
        stderr: () => undefined,
        readStdin,
      },
      timeoutMs: 1000,
      author: 'agent:tester',
    });
    await server.connect(serverSide);
    const client = new Client({ name: 'inmem', version: '0.0.0' });
    clients.push(client);
    await client.connect(clientSide);
    const answer = await client.callTool({
      name: 'onart',
      arguments: { command: 'window fill --prompt-file -' },
    });
    expect(readStdin).not.toHaveBeenCalled();
    expect(JSON.stringify(answer.content)).toContain('stdin');
  });
});
