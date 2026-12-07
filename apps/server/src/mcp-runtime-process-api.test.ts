import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

import { makeMcpLauncher, makeWindowsProcessInfo } from '@onart/infra';
import { FAKE_MCP_SCRIPT, freeLocalPort } from '@onart/infra/testing';
import { describe, expect, it } from 'vitest';

import { startAgent, useAgentWorld } from './testing/agent-world.ts';
import { waitFor } from '@onart/contracts/testing';

import type { AgentHarness } from './testing/agent-world.ts';

// The real launcher and the real process table with a fake `onart mcp --http` (a Node script that listens, ends when its stdin
// closes and exits 12 on a taken port): the studio's MCP server is spawned, probed, recorded and ended for real, on a free port
// (never 9223–9232, 9240–9254 or 9260–9289), and the user's studio is never touched.
useAgentWorld();

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const connects = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => {
      resolve(true); // the port is in use: someone listens
    });
    server.listen(port, '127.0.0.1', () => {
      server.close(() => {
        resolve(false);
      });
    });
  });

/** A studio whose MCP runtime spawns the fake script for real. */
const startReal = (config: Record<string, unknown> = {}) => {
  const info = makeWindowsProcessInfo();
  return startAgent({
    config,
    realMcp: {
      launcher: makeMcpLauncher({ info }),
      info,
      exe: process.execPath,
      cliMain: FAKE_MCP_SCRIPT,
    },
  });
};

/** The PID the studio recorded for its MCP server (`run/mcp.json`). */
const pidOf = (h: AgentHarness): number =>
  (JSON.parse(readFileSync(join(h.dataDir, 'run', 'mcp.json'), 'utf8')) as { pid: number }).pid;

describe('the MCP server as a real process', () => {
  it('spawns on switch-on, listens on the port, and is ended with the switch', async () => {
    const port = await freeLocalPort();
    const h = await startReal({ agent: { mcp: { port } } });
    await h.lead.settings.set({ agent: { mcp: { enabled: true } } });
    await waitFor(async () => (await h.status()).state === 'listening', 'the server to listen');
    const pid = pidOf(h);
    expect(alive(pid)).toBe(true);
    expect(await connects(port)).toBe(true);

    await h.lead.settings.set({ agent: { mcp: { enabled: false } } });
    await waitFor(async () => (await h.status()).state === 'off', 'the server to stop');
    await waitFor(() => !alive(pid), 'the process to go');
    expect(await connects(port)).toBe(false);
  }, 60_000);

  it('is ended when the studio stops, with nothing left running', async () => {
    const port = await freeLocalPort();
    const h = await startReal({ agent: { mcp: { enabled: true, port } } });
    await waitFor(async () => (await h.status()).state === 'listening', 'the server to listen');
    const pid = pidOf(h);
    await h.app.stop();
    await waitFor(() => !alive(pid), 'the process to go');
    expect(await connects(port)).toBe(false);
  }, 60_000);

  it('reports a port another program holds as port-busy, without spawning', async () => {
    const port = await freeLocalPort();
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(port, '127.0.0.1', resolve));
    try {
      const h = await startReal({ agent: { mcp: { enabled: true, port } } });
      await waitFor(async () => (await h.status()).state === 'failed', 'the failure');
      expect(await h.status()).toMatchObject({ enabled: true, reason: 'port-busy' });
      expect(await connects(port)).toBe(true); // the blocker still holds it
    } finally {
      blocker.close();
    }
  }, 60_000);
});
