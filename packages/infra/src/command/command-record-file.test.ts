import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeCommandRecordFile } from './command-record-file.ts';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'command-record-'));
  mkdirSync(join(dir, 'run'));
  file = join(dir, 'run', 'command.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeCommandRecordFile', () => {
  it('reads none before the first registration, then the folder written, and none again from a file that does not parse', async () => {
    const record = makeCommandRecordFile(file);
    expect(await record.read()).toBeUndefined();

    await record.write('E:\\Studio\\cmd');
    expect(await record.read()).toBe('E:\\Studio\\cmd');

    writeFileSync(file, '{ not json');
    expect(await record.read()).toBeUndefined();
  });
});
