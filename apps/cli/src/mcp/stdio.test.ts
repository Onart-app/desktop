import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterEach, describe, expect, it } from 'vitest';

import {
  eventStream,
  fakeStudio,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
  until,
} from '../testing/fake-studio.ts';
import { FRAME, PROJECT, SUBMITTED, THREAD, job } from '../testing/fixtures.ts';
import { INSTRUCTIONS } from './instructions.ts';
import { TOOLS } from './server.ts';

/**
 * The real `onart mcp` process over stdio (`node main.ts mcp`), against a fake studio in this process:
 * what a client sees on the wire. The client is the SDK's own.
 */
const MAIN = fileURLToPath(new URL('../main.ts', import.meta.url));

const QUEUE = {
  paused: false,
  running: null,
  queued: 0,
  waitingGpu: 0,
  llm: [],
  loaded: [],
  warming: null,
  waitingModel: 0,
  spell: null,
  turns: [],
};
const STATUS = {
  version: '0.0.0',
  startedAt: '2026-10-16T10:00:00.000Z',
  engine: { kind: 'comfy', state: 'stopped', model: null },
  queue: QUEUE,
  gpu: null,
  memory: { totalMb: 65_536, freeMb: 24_000 },
  disks: [],
};

const studio = (jobs: (call: number) => unknown = () => [job()]) =>
  fakeStudio(
    studioRoutes({
      '/rpc/system/status': () => STATUS,
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/jobs/list': (_input, call) => jobs(call),
      '/rpc/frames/get': () => FRAME,
    }),
  );

const baseEnv = (url: string): Record<string, string> => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  ),
  ONART_URL: url,
  CLAUDE_PROJECT_DIR: '/mnt/e/Other Project',
});

let closers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(closers.map((close) => close()));
  closers = [];
  await stopFakeStudio();
});

/** An SDK client connected to a fresh `onart mcp` process whose studio is at `url`. */
async function connect(url: string): Promise<{ client: Client; stderr: () => string }> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [MAIN, 'mcp', '--tools'],
    env: baseEnv(url),
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const client = new Client({ name: 'test', version: '0.0.0' });
  closers.push(() => client.close());
  await client.connect(transport);
  return { client, stderr: () => stderr };
}

const structured = (result: { structuredContent?: unknown }): Record<string, unknown> =>
  result.structuredContent as Record<string, unknown>;

describe('onart mcp over stdio', () => {
  it('serves the instructions and every tool of TOOLS as a closed object', async () => {
    const { client } = await connect(await studio());
    expect(client.getInstructions()).toBe(INSTRUCTIONS);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(TOOLS.map((tool) => tool.name));
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.annotations?.openWorldHint).toBe(false);
    }
  });

  it('refuses a misspelled field as an error result, never running the call', async () => {
    const { client } = await connect(await studio());
    const before = seen.length;
    const result = await client.callTool({
      name: 'generate',
      arguments: { prompt: 'a coin', seeds: 42 },
    });
    expect(result.isError).toBe(true);
    expect(seen.length).toBe(before);
  });

  it('answers studio status as the mcp client', async () => {
    const { client } = await connect(await studio());
    const result = await client.callTool({ name: 'studio', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(structured(result)).toEqual(STATUS);
    expect(seen[0]?.headers['x-onart-client']).toBe('mcp');
  });

  it('runs a generate with wait and signs with the project folder Claude Code names', async () => {
    const { client } = await connect(await studio());
    const updates: string[] = [];
    const result = await client.callTool(
      { name: 'generate', arguments: { prompt: 'a coin', project: 'demo' } },
      { onprogress: (progress) => updates.push(progress.message ?? '') },
    );
    expect(result.isError).toBeFalsy();
    expect(structured(result)).toMatchObject({
      status: 'done',
      turnId: 'trn_0123456789',
      frames: [{ id: 'frm_0123456789', path: { wsl: '/mnt/e/out/main/coin_qwen21_s7.png' } }],
    });
    expect(inputsOf('/rpc/generate/submit')).toMatchObject([{ author: 'agent:other-project' }]);
    expect(updates[0]).toMatch(/^trn_0123456789 /);
  });

  it('turns schema-invalid input and a studio failure into isError results', async () => {
    const { client } = await connect(await studio());
    const invalid = await client.callTool({ name: 'generate', arguments: { prompt: 7 } });
    expect(invalid.isError).toBe(true);
    const relative = await client.callTool({
      name: 'generate',
      arguments: { prompt: 'a', project: 'demo', init: 'in.png' },
    });
    expect(relative.isError).toBe(true);
    expect(structured(relative)).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });

  it('keeps serving after a call is cancelled mid-wait, and never cancels the jobs', async () => {
    const { client } = await connect(await studio(() => [job({ state: 'running' })]));
    const controller = new AbortController();
    const running = client.callTool(
      { name: 'generate', arguments: { prompt: 'a', project: 'demo', wait_timeout_s: 60 } },
      { signal: controller.signal },
    );
    await until(() => inputsOf('/rpc/jobs/list').length > 0);
    controller.abort();
    await expect(running).rejects.toThrow();
    // the next call is served, and once it is answered the cancelled wait has had its turn to end: it polls no more
    const result = await client.callTool({ name: 'studio', arguments: {} });
    expect(structured(result)).toEqual(STATUS);
    const polls = inputsOf('/rpc/jobs/list').length;
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(inputsOf('/rpc/jobs/list')).toHaveLength(polls);
    expect(inputsOf('/rpc/jobs/cancel')).toHaveLength(0);
  });

  it('does not wait on a studio that is not there: STUDIO_UNREACHABLE with a hint', async () => {
    const { client } = await connect('http://127.0.0.1:1');
    const result = await client.callTool({ name: 'studio', arguments: {} });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('STUDIO_UNREACHABLE');
    expect(JSON.stringify(result.content)).toContain('ask the user to start Onart');
  });
});

const WEBP = Buffer.from('RIFFxxxxWEBPpreview');

describe('onart mcp over stdio: the later tools', () => {
  it('returns preview images from the studio next to the frame', async () => {
    const routes = studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/frames/get': () => FRAME,
    });
    const url = await fakeStudio((request, response) => {
      if (request.url?.startsWith('/files/') === true) {
        response.writeHead(200, { 'content-type': 'image/webp' });
        response.end(WEBP);
        return;
      }
      routes(request, response);
    });
    const { client } = await connect(url);
    const result = await client.callTool({
      name: 'frames',
      arguments: { action: 'get', id: FRAME.id, preview: true },
    });
    expect(result.isError).toBeFalsy();
    expect(structured(result)).toMatchObject({ id: FRAME.id });
    const images = (result.content as { type: string; data?: string }[]).filter(
      (block) => block.type === 'image',
    );
    expect(images).toEqual([
      { type: 'image', mimeType: 'image/webp', data: WEBP.toString('base64') },
    ]);
    expect(seen.some((request) => request.url === `/files/${FRAME.id}?w=768`)).toBe(true);
  });

  it('cancels a feed wait_picks mid-wait: the next call is answered at once and the stream closes', async () => {
    let open = 0;
    const stream = eventStream((request, response) => {
      routes(request, response);
    });
    const routes = studioRoutes({
      '/rpc/system/status': () => STATUS,
      '/rpc/projects/list': () => [{ ...PROJECT, slug: 'sandbox' }],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/picks/list': () => ({ lastSeq: 1, more: false, changes: [], current: [] }),
    });
    const url = await fakeStudio((request, response) => {
      if (request.url === '/rpc/events') {
        open += 1;
        response.on('close', () => {
          open -= 1;
        });
      }
      stream.handler(request, response);
    });
    const { client } = await connect(url);
    const controller = new AbortController();
    const running = client.callTool(
      {
        name: 'feed',
        arguments: { action: 'wait_picks', project: 'sandbox', since: 1, wait_timeout_s: 120 },
      },
      { signal: controller.signal },
    );
    await until(() => open === 1);
    controller.abort();
    await expect(running).rejects.toThrow();
    await until(() => open === 0);
    // a wait still held would answer only after its 120 s, far past the test's own limit
    const result = await client.callTool({ name: 'studio', arguments: {} });
    expect(structured(result)).toEqual(STATUS);
  });
});

describe('the wire of onart mcp', () => {
  it('writes nothing but one JSON-RPC message per line, with no CR, and ends when stdin closes', async () => {
    const url = await studio();
    const child = spawn(process.execPath, [MAIN, 'mcp', '--tools'], {
      env: baseEnv(url),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
    });
    const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
    const send = (message: object): void => {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    };
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'raw', version: '0' },
      },
    });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    send({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'studio', arguments: {} },
    });
    await until(() => stdout.split('\n').filter(Boolean).length >= 3);

    // a process that outlived its closed stdin would never exit: the test's own limit ends that
    child.stdin.end();
    expect(await exited).toBe(0);

    expect(stdout).not.toContain('\r');
    const lines = stdout.split('\n').filter(Boolean);
    for (const line of lines) {
      expect(JSON.parse(line)).toMatchObject({ jsonrpc: '2.0' });
    }
    const ids = lines.map((line) => (JSON.parse(line) as { id?: number }).id);
    expect(ids).toEqual(expect.arrayContaining([1, 2, 3]));
  });

  it('refuses an unknown option on stderr with exit 1 and nothing on stdout', async () => {
    const child = spawn(process.execPath, [MAIN, 'mcp', '--bogus', '1'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const code = await new Promise<number | null>((resolve) => child.once('exit', resolve));
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/Unknown option '--bogus'/);
  });
});
