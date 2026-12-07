import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { eventStream, fakeStudio, rpc, seen, stopFakeStudio } from './testing/fake-studio.ts';
import { createStudioClient, locateStudio } from './studio-client.ts';

// the abort test below collects garbage on demand, as a long-lived process does on its own
setFlagsFromString('--expose-gc');

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'cli-locate-'));
  mkdirSync(join(dataDir, 'run'));
});
afterEach(async () => {
  await stopFakeStudio();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const record = (port: number) =>
  JSON.stringify({
    pid: 4242,
    startedAt: '2026-10-16T10:00:00.000Z',
    exePath: 'E:\\MyStudio\\node_modules\\.bin\\node.exe',
    port,
  });

describe('locateStudio', () => {
  it('prefers ONART_URL, then the PID file’s port, then the default 9240', async () => {
    writeFileSync(join(dataDir, 'run', 'studio.pid'), record(9355));
    expect(await locateStudio({ ONART_URL: 'http://127.0.0.1:9999/' }, dataDir)).toBe(
      'http://127.0.0.1:9999',
    );
    expect(await locateStudio({}, dataDir)).toBe('http://127.0.0.1:9355');
    expect(await locateStudio({ ONART_URL: '  ' }, dataDir)).toBe('http://127.0.0.1:9355');
    rmSync(join(dataDir, 'run', 'studio.pid'));
    expect(await locateStudio({}, dataDir)).toBe('http://127.0.0.1:9240');
    expect(await locateStudio({})).toBe('http://127.0.0.1:9240');
  });

  it('takes an explicit port over the PID file, but never over ONART_URL', async () => {
    writeFileSync(join(dataDir, 'run', 'studio.pid'), record(9355));
    expect(await locateStudio({}, dataDir, 9777)).toBe('http://127.0.0.1:9777');
    expect(await locateStudio({ ONART_URL: 'http://127.0.0.1:9999' }, dataDir, 9777)).toBe(
      'http://127.0.0.1:9999',
    );
  });

  it('falls back to the default for a PID file that is not a record', async () => {
    writeFileSync(join(dataDir, 'run', 'studio.pid'), '{ "port": 99');
    expect(await locateStudio({}, dataDir)).toBe('http://127.0.0.1:9240');
    writeFileSync(join(dataDir, 'run', 'studio.pid'), JSON.stringify({ port: 9355 }));
    expect(await locateStudio({}, dataDir)).toBe('http://127.0.0.1:9240');
  });

  it('refuses a ONART_URL that is not http(s)', async () => {
    expect(await locateStudio({ ONART_URL: 'ftp://x' }, dataDir)).toBeUndefined();
    expect(await locateStudio({ ONART_URL: 'nonsense' }, dataDir)).toBeUndefined();
  });
});

describe('createStudioClient', () => {
  it('sends the given client name in the client header, `cli` by default', async () => {
    const url = await fakeStudio(rpc(200, []));
    await createStudioClient(url).jobs.list({});
    await createStudioClient(url, 'mcp').jobs.list({});
    expect(seen.map((request) => request.headers['x-onart-client'])).toEqual(['cli', 'mcp']);
  });

  it('ends an event stream at its abort, however long it was open (a collection in between)', async () => {
    const events = eventStream(rpc(200, []));
    const client = createStudioClient(await fakeStudio(events.handler));
    const control = new AbortController();
    const stream = await client.events(undefined, { signal: control.signal });
    events.push({ id: 1 });
    await stream.next();
    // what a long-lived `onart mcp` meets: Node's fetch held the link's request, and with it the abort, only weakly
    const gc = runInNewContext('gc') as () => void;
    for (let turn = 0; turn < 5; turn += 1) {
      gc();
      await new Promise(setImmediate);
    }
    control.abort();
    await expect(stream.next()).rejects.toThrow(/abort/i);
  });
});
