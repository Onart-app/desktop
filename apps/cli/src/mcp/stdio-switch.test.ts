import { PassThrough } from 'node:stream';

import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, inputsOf, stopFakeStudio, studioRoutes } from '../testing/fake-studio.ts';
import { PROJECT } from '../testing/fixtures.ts';
import { serveMcp } from './serve.ts';
import { MCP_OFF_EXIT, MCP_OFF_LINE, studioSwitch } from './switch.ts';

import type { CliEnvironment } from '../environment.ts';

/**
 * `onart mcp` over stdio and the switch of Settings → «Агент»: it refuses at its start while the switch is off,
 * asks again before each call, and ends its session (never the jobs) when the switch goes off. `serveMcp` runs here in this
 * process, over an in-memory transport and a fake studio: no `onart` process to start, so nothing waits on the machine's speed.
 * The real process over stdio is `stdio.test.ts`; the switch mid-wait and the headers of a call are `server.test.ts`.
 */

/** What `agent.status` answers: flipped by a test. */
let switchOn = true;
const status = (): unknown => ({
  enabled: switchOn,
  state: switchOn ? 'listening' : 'off',
  port: 9243,
  url: 'http://127.0.0.1:9243/mcp',
});

const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/agent/status': status,
      '/rpc/projects/list': () => [PROJECT],
    }),
  );

/** An environment on `url` that records stderr. */
const envOn = (url: string): { io: CliEnvironment; stderr: string[] } => {
  const stderr: string[] = [];
  return {
    io: {
      env: { ONART_URL: url },
      cwd: 'E:\\MyStudio',
      stdout: () => undefined,
      stderr: (text) => stderr.push(text),
      pollMs: 10,
    },
    stderr,
  };
};

const consoles = { log: console.log, info: console.info, debug: console.debug };
let clients: Client[] = [];

afterEach(async () => {
  switchOn = true;
  // `serveMcp` points these at stderr for the life of a process; a test restores them
  Object.assign(console, consoles);
  await Promise.all(clients.map((client) => client.close()));
  clients = [];
  await stopFakeStudio();
});

describe('the switch of Settings → «Агент» over stdio', () => {
  it('refuses at its start while the switch is off: one line on stderr, the exit code of a refusal, no tool served', async () => {
    switchOn = false;
    const { io, stderr } = envOn(await studio());
    expect(await serveMcp(['--tools'], io, { stdin: new PassThrough() })).toBe(MCP_OFF_EXIT);
    expect(stderr).toEqual([`${MCP_OFF_LINE}\n`]);
    expect(inputsOf('/rpc/projects/list')).toHaveLength(0);
  });

  it('is not off when the studio cannot say: unreachable, or older than the switch', async () => {
    for (const url of [
      'http://127.0.0.1:1',
      await fakeStudio(studioRoutes({ '/rpc/projects/list': () => [PROJECT] })),
    ]) {
      expect(await studioSwitch(envOn(url).io, 1000).isOff()).toBe(false);
    }
  });

  it('asks again before each call: switched off after the first call, the second is refused and the session ends', async () => {
    const { io, stderr } = envOn(await studio());
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const serving = serveMcp(['--tools'], io, { stdin: new PassThrough(), transport: serverSide });
    const client = new Client({ name: 'test', version: '0.0.0' });
    clients.push(client);
    await client.connect(clientSide);

    const first = await client.callTool({ name: 'projects', arguments: { action: 'list' } });
    expect(first.isError).toBeFalsy();

    switchOn = false;
    const refused = await client.callTool({ name: 'projects', arguments: { action: 'list' } });
    expect(refused.isError).toBe(true);
    expect((refused.structuredContent as { error?: unknown } | undefined)?.error).toMatchObject({
      code: 'FORBIDDEN',
      details: { mcpOff: true },
    });
    expect(await serving).toBe(0);
    expect(stderr.join('')).toContain('switched off');
    expect(inputsOf('/rpc/projects/list')).toHaveLength(1);
  });
});
