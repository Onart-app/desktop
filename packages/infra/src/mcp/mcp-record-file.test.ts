import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeMcpRecordFile } from './mcp-record-file.ts';

import type { McpRecord } from '@onart/core';

const RECORD: McpRecord = {
  pid: 4242,
  facts: {
    pid: 4242,
    parentPid: 100,
    exePath: 'E:\\MyStudio\\node_modules\\.bin\\node.exe',
    commandLine: 'node.exe apps\\cli\\src\\main.ts mcp --http --port 9243',
    startedAt: '2026-10-19T10:00:00.000Z',
  },
  port: 9243,
  startedAt: '2026-10-19T10:00:00.123Z',
};

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'infra-mcp-record-'));
  file = join(dir, 'run', 'mcp.json');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeMcpRecordFile', () => {
  it('reads nothing from a missing file, then what was written, then nothing after a clear', async () => {
    const store = makeMcpRecordFile(file);
    expect(await store.read()).toBeUndefined();
    await store.write(RECORD);
    expect(await store.read()).toEqual(RECORD);
    await store.clear();
    expect(await store.read()).toBeUndefined();
  });

  it('reads a broken or foreign file as no record', async () => {
    const store = makeMcpRecordFile(file);
    await store.write(RECORD);
    await writeFile(file, '{"pid": "x"}', 'utf8');
    expect(await store.read()).toBeUndefined();
    await writeFile(file, 'not json', 'utf8');
    expect(await store.read()).toBeUndefined();
  });
});
