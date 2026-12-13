import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { startAgent, useAgentWorld } from './testing/agent-world.ts';

import { refusalOf } from './testing/refusal.ts';
import { waitFor } from '@onart/contracts/testing';

import type { AgentHarness } from './testing/agent-world.ts';

// The settings `agent.mcp.enabled` and `agent.mcp.port`: marks, merge, the port rule, and the MCP server that
// follows them live. The fake machine spawns nothing and binds nothing.
useAgentWorld();

const listening = (h: AgentHarness) => async (): Promise<boolean> =>
  (await h.status()).state === 'listening';

describe('the agent settings', () => {
  it('shows the switch off on a studio that spawns nothing, marks both keys live, writes only what the call names and announces settings.changed', async () => {
    const h = await startAgent({
      config: { ports: { engine: 9300 }, allowedHosts: ['pc.ts.net'] },
    });
    expect((await h.client.settings.get()).agent).toEqual({
      mcp: { enabled: false, port: 9243 },
      maintenance: { enabled: false, message: '' },
    });
    expect(await h.status()).toMatchObject({
      enabled: false,
      state: 'off',
      port: 9243,
      url: 'http://127.0.0.1:9243/mcp',
    });
    // the answer also says where this build's own CLI is, for the agent's section of the settings
    expect((await h.status()).paths).toMatchObject({ command: 'none' });
    expect(h.mcp.runs).toHaveLength(0);
    // a call that names nothing touches nothing
    expect(JSON.parse(h.configText())).toEqual({
      ports: { engine: 9300 },
      allowedHosts: ['pc.ts.net'],
    });

    const first = await h.lead.settings.set({ agent: { mcp: { enabled: true } } });
    expect(first.agent).toEqual({
      mcp: { enabled: true, port: 9243 },
      maintenance: { enabled: false, message: '' },
    });
    const second = await h.lead.settings.set({ agent: { mcp: { port: 9300 + 1 } } });
    expect(second.agent).toEqual({
      mcp: { enabled: true, port: 9301 },
      maintenance: { enabled: false, message: '' },
    });
    expect(JSON.parse(h.configText())).toEqual({
      version: 1,
      ports: { engine: 9300 },
      allowedHosts: ['pc.ts.net'],
      agent: { mcp: { enabled: true, port: 9301 } },
    });
    const [changed] = h.events('settings.changed').slice(-1);
    expect(changed?.data).toMatchObject({ agent: { mcp: { enabled: true, port: 9301 } } });
  });
});

describe('the MCP port rule', () => {
  it.each([
    [9240, 'studio-port'],
    [9241, 'engine-port'],
  ])(
    'refuses %d as the %s with a typed INVALID_INPUT, leaving the file and the server alone',
    async (port, reason) => {
      const h = await startAgent();
      await h.lead.settings.set({ agent: { mcp: { enabled: true } } });
      await waitFor(listening(h), 'the server');
      const before = h.configText();
      expect(await refusalOf(h.lead.settings.set({ agent: { mcp: { port } } }))).toEqual({
        code: 'INVALID_INPUT',
        message: expect.any(String) as string,
        data: { key: 'agent.mcp.port', reason },
      });
      expect(h.configText()).toBe(before);
      expect((await h.status()).port).toBe(9243);
      expect(h.mcp.runs).toHaveLength(1);
    },
  );

  it('refuses the port the studio really listens on, which a pinned test studio takes from the OS', async () => {
    const h = await startAgent();
    expect(
      await refusalOf(h.lead.settings.set({ agent: { mcp: { port: h.studio.port } } })),
    ).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'agent.mcp.port', reason: 'studio-port' },
    });
  });

  it("refuses a studio port that would take the MCP server's, naming network.port", async () => {
    const h = await startAgent();
    await h.lead.settings.set({ agent: { mcp: { port: 9330 } } });
    expect(await refusalOf(h.lead.settings.set({ network: { port: 9330 } }))).toEqual({
      code: 'INVALID_INPUT',
      message: expect.any(String) as string,
      data: { key: 'network.port', reason: 'studio-port' },
    });
  });
});

describe('the MCP server follows the settings live', () => {
  it('starts when the switch goes on, with the studio’s address, and says so by event and by status', async () => {
    const h = await startAgent();
    await h.lead.settings.set({ agent: { mcp: { enabled: true } } });
    await waitFor(listening(h), 'the server to listen');
    expect(h.mcp.runs).toHaveLength(1);
    const [run] = h.mcp.runs;
    expect(run?.launch.args.slice(-4)).toEqual(['mcp', '--http', '--port', '9243']);
    expect(run?.launch.args[0]).toMatch(/apps[\\/]cli[\\/]src[\\/]main\.ts$/);
    expect(run?.launch.env.ONART_URL).toBe(h.studio.url);
    expect(run?.launch.logFile).toBe(join(h.dataDir, 'logs', 'mcp.log'));
    expect(JSON.parse(readFileSync(join(h.dataDir, 'run', 'mcp.json'), 'utf8'))).toMatchObject({
      pid: run?.pid,
      port: 9243,
    });
    const states = h.events('agent.mcp').map((event) => (event.data as { state: string }).state);
    expect(states).toEqual(['starting', 'listening']);
  });

  it('ends the server when the switch goes off: its stdin closed, its record cleared', async () => {
    const h = await startAgent();
    await h.lead.settings.set({ agent: { mcp: { enabled: true } } });
    await waitFor(listening(h), 'the server to listen');
    await h.lead.settings.set({ agent: { mcp: { enabled: false } } });
    await waitFor(async () => (await h.status()).state === 'off', 'the server to stop');
    expect(h.mcp.runs[0]).toMatchObject({ stdinClosed: true, alive: false });
    expect(JSON.parse(readFileSync(join(h.dataDir, 'run', 'mcp.json'), 'utf8'))).toBeNull();
    expect(h.mcp.terminated).toEqual([]);
  });

  it('moves the server to a new port', async () => {
    const h = await startAgent({ config: { agent: { mcp: { enabled: true } } } });
    await waitFor(listening(h), 'the server to listen');
    await h.lead.settings.set({ agent: { mcp: { port: 9350 } } });
    await waitFor(
      async () => (await h.status()).port === 9350 && (await listening(h)()),
      'the move',
    );
    expect(h.mcp.runs.map((run) => [run.port, run.alive])).toEqual([
      [9243, false],
      [9350, true],
    ]);
    expect((await h.status()).url).toBe('http://127.0.0.1:9350/mcp');
  });

  it('is read at start: an enabled config starts the server with no call', async () => {
    const h = await startAgent({ config: { agent: { mcp: { enabled: true, port: 9360 } } } });
    await waitFor(listening(h), 'the server to listen');
    expect(h.mcp.runs[0]?.port).toBe(9360);
  });

  it('reports a taken port as failed / port-busy, keeps the switch on and never touches the owner', async () => {
    const h = await startAgent({
      before: ({ mcp }) => {
        mcp.add(
          { pid: 777, parentPid: 1, exePath: 'C:\\x\\other.exe', commandLine: 'o', startedAt: 't' },
          9243,
        );
      },
    });
    await h.lead.settings.set({ agent: { mcp: { enabled: true } } });
    await waitFor(async () => (await h.status()).state === 'failed', 'the failure');
    expect(await h.status()).toMatchObject({ enabled: true, state: 'failed', reason: 'port-busy' });
    expect((await h.client.settings.get()).agent?.mcp.enabled).toBe(true);
    expect(h.mcp.runs).toHaveLength(0);
    expect(h.mcp.terminated).toEqual([]);
    const last = h.events('agent.mcp').at(-1);
    expect(last?.data).toMatchObject({ state: 'failed', reason: 'port-busy' });
  });

  it('agent.retry starts a failed server afresh once the port is free, and touches nothing else', async () => {
    const h = await startAgent({
      before: ({ mcp }) => {
        mcp.add(
          { pid: 777, parentPid: 1, exePath: 'C:\\x\\other.exe', commandLine: 'o', startedAt: 't' },
          9243,
        );
      },
    });
    await h.lead.settings.set({ agent: { mcp: { enabled: true } } });
    await waitFor(async () => (await h.status()).state === 'failed', 'the failure');

    // still held: the same word again, and the owner is left alone
    expect(await h.lead.agent.retry()).toMatchObject({ state: 'failed', reason: 'port-busy' });
    expect(h.mcp.runs).toHaveLength(0);
    expect(h.mcp.terminated).toEqual([]);

    h.mcp.remove(777);
    expect(await h.lead.agent.retry()).toMatchObject({ enabled: true, state: 'listening' });
    expect(h.mcp.runs).toHaveLength(1);
    expect(h.events('agent.mcp').at(-1)?.data).toMatchObject({ state: 'listening' });

    // a second press on a healthy server restarts nothing
    expect(await h.lead.agent.retry()).toMatchObject({ state: 'listening' });
    expect(h.mcp.runs).toHaveLength(1);
  });

  it('is failed / no-cli in a studio with no launcher, which can never spawn the server', async () => {
    const h = await startAgent({ noLaunch: true });
    await h.lead.settings.set({ agent: { mcp: { enabled: true } } });
    await waitFor(async () => (await h.status()).state === 'failed', 'the failure');
    expect(await h.status()).toMatchObject({ state: 'failed', reason: 'no-cli' });
    expect(h.mcp.runs).toHaveLength(0);
  });

  it('ends the server when the studio stops', async () => {
    const h = await startAgent({ config: { agent: { mcp: { enabled: true } } } });
    await waitFor(listening(h), 'the server to listen');
    await h.app.stop();
    expect(h.mcp.runs[0]).toMatchObject({ stdinClosed: true, alive: false });
  });

  it('ends a server a crashed studio left, by its record and facts, at start', async () => {
    const facts = {
      pid: 555,
      parentPid: 1,
      exePath: process.execPath,
      commandLine: 'node mcp --http --port 9243',
      startedAt: '2026-10-19T09:00:00.000Z',
    };
    const h = await startAgent({
      before: ({ dataDir, mcp }) => {
        mcp.add(facts, 9243);
        mkdirSync(join(dataDir, 'run'), { recursive: true });
        writeFileSync(
          join(dataDir, 'run', 'mcp.json'),
          JSON.stringify({ pid: 555, facts, port: 9243, startedAt: facts.startedAt }),
        );
      },
    });
    expect(h.mcp.terminated).toEqual([555]);
    expect(JSON.parse(readFileSync(join(h.dataDir, 'run', 'mcp.json'), 'utf8'))).toBeNull();
  });
});
