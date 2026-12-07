import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeShellRecordFile } from './shell-record-file.ts';

import type { ShellRecord } from '@onart/contracts';

const RECORD: ShellRecord = {
  pid: 5150,
  facts: {
    startedAt: '2026-10-24T09:00:00.123Z',
    exePath: 'E:\\Studio\\engines\\electron\\electron.exe',
  },
  recordedAt: '2026-10-24T09:00:05.000Z',
};

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'infra-shell-record-'));
  file = join(dir, 'shell.json');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeShellRecordFile', () => {
  it('reads the record the shell wrote, and nothing once it wrote null or a file that is no record', async () => {
    const store = makeShellRecordFile(file);
    expect(await store.read()).toBeUndefined();
    await store.write(RECORD);
    expect(await store.read()).toEqual(RECORD);

    await store.clear();
    expect(await store.read()).toBeUndefined();
    await writeFile(file, '{"pid": 5150}', 'utf8');
    expect(await store.read()).toBeUndefined();
  });
});
