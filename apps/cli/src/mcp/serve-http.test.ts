import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

import { MCP_HTTP_PATH, MCP_PORT_BUSY_EXIT } from '@onart/contracts';
import { Client } from '@modelcontextprotocol/client';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { waitFor } from '@onart/contracts/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, seen, stopFakeStudio, studioRoutes } from '../testing/fake-studio.ts';
import { PROJECT } from '../testing/fixtures.ts';

import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import type { Server } from 'node:net';

/**
 * The process form of `onart mcp --http`: what the studio's supervisor relies on. It ends with exit 0 when its stdin
 * ends (the leash) or closes, exits `MCP_PORT_BUSY_EXIT` when the port is taken, reads the studio from `ONART_URL` and serves on
 * 127.0.0.1 only.
 */
const MAIN = fileURLToPath(new URL('../main.ts', import.meta.url));

const children: ChildProcessWithoutNullStreams[] = [];
const blockers: Server[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) {
    child.kill();
  }
  await Promise.all(
    blockers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
  await stopFakeStudio();
});

interface Started {
  readonly child: ChildProcessWithoutNullStreams;
  readonly stderr: () => string;
  readonly exited: Promise<number | null>;
}

function start(args: readonly string[], studioUrl: string): Started {
  const child = spawn(process.execPath, [MAIN, 'mcp', '--tools', ...args], {
    env: { ...process.env, ONART_URL: studioUrl },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  children.push(child);
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
  const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
  return { child, stderr: () => stderr, exited };
}

/** The port the process says it listens on. */
async function listening(run: Started): Promise<number> {
  let port = 0;
  await waitFor(() => {
    const found = /listening on http:\/\/127\.0\.0\.1:(\d+)\/mcp/.exec(run.stderr());
    port = Number(found?.[1] ?? 0);
    return port > 0;
  }, 'the MCP process to listen');
  return port;
}

const studio = () => fakeStudio(studioRoutes({ '/rpc/projects/list': () => [PROJECT] }));

describe('onart mcp --http as a process', () => {
  it('listens on loopback, serves a tool call against the studio of ONART_URL, and ends with 0 when stdin ends', async () => {
    const run = start(['--http', '--port', '0'], await studio());
    const port = await listening(run);
    const client = new Client({ name: 'proc', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(
        new URL(`http://127.0.0.1:${String(port)}${MCP_HTTP_PATH}`),
      ),
    );
    const result = await client.callTool({ name: 'projects', arguments: { action: 'list' } });
    expect(result.isError).toBeFalsy();
    expect(seen.at(-1)?.headers['x-onart-client']).toBe('mcp');
    // the studio ends this process itself: it never asks the switch
    expect(seen.some((request) => request.url?.startsWith('/rpc/agent') === true)).toBe(false);
    await client.close();

    const began = Date.now();
    run.child.stdin.end();
    expect(await run.exited).toBe(0);
    expect(Date.now() - began).toBeLessThan(3000);
  });

  it('ends with 0 when stdin is destroyed, not ended', async () => {
    const run = start(['--http', '--port', '0'], await studio());
    await listening(run);
    run.child.stdin.destroy();
    expect(await run.exited).toBe(0);
  });

  it('exits MCP_PORT_BUSY_EXIT when the port is taken, and says so on stderr', async () => {
    const blocker = createServer();
    blockers.push(blocker);
    const taken = await new Promise<number>((resolve) => {
      blocker.listen(0, '127.0.0.1', () => {
        resolve((blocker.address() as { port: number }).port);
      });
    });
    const run = start(['--http', '--port', String(taken)], await studio());
    expect(await run.exited).toBe(MCP_PORT_BUSY_EXIT);
    expect(MCP_PORT_BUSY_EXIT).toBe(12);
    expect(run.stderr()).toContain('EADDRINUSE');
  });

  it('refuses --port without --http, with exit 1 and nothing on stdout', async () => {
    const run = start(['--port', '9243'], await studio());
    let stdout = '';
    run.child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    expect(await run.exited).toBe(1);
    expect(stdout).toBe('');
    expect(run.stderr()).toMatch(/--port needs --http/);
  });
});
