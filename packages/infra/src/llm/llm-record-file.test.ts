import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeLlmRecordFile } from './llm-record-file.ts';

import type { LlmRecord } from '@onart/core';

const RECORD: LlmRecord = {
  pid: 4242,
  facts: {
    pid: 4242,
    parentPid: 100,
    exePath: 'E:\\MyStudio\\engines\\llama\\llama-server.exe',
    commandLine: 'llama-server.exe -m x.gguf --port 9250',
    startedAt: '2026-10-19T10:00:00.000Z',
  },
  port: 9250,
  model: 'Qwen3.5-4B-Q6_K.gguf',
  startedAt: '2026-10-19T10:00:00.123Z',
  logOffset: 1234,
};

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'infra-llm-record-'));
  file = join(dir, 'run', 'llm.json');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeLlmRecordFile', () => {
  it('writes the record, reads it back, and clears it to an empty record', async () => {
    const store = makeLlmRecordFile(file);
    expect(await store.read()).toBeUndefined();

    await store.write(RECORD);
    expect(await store.read()).toEqual(RECORD);
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ pid: 4242, port: 9250 });

    await store.clear();
    expect(await store.read()).toBeUndefined();
    expect(JSON.parse(await readFile(file, 'utf8'))).toBeNull();
  });

  it('reads a broken or out-of-shape file as none', async () => {
    const store = makeLlmRecordFile(file);
    await store.write(RECORD);

    await writeFile(file, '{ not json');
    expect(await store.read()).toBeUndefined();
    await writeFile(file, JSON.stringify({ ...RECORD, port: 'nine' }));
    expect(await store.read()).toBeUndefined();
    await writeFile(file, JSON.stringify({ ...RECORD, facts: { pid: 1 } }));
    expect(await store.read()).toBeUndefined();
  });
});
