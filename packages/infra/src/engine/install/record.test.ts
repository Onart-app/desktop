import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSandbox } from './fake-machine.ts';
import {
  lockSha256,
  readInstallRecord,
  recordHas,
  removeInstallRecord,
  writeInstallRecord,
} from './record.ts';

import type { Sandbox } from './fake-machine.ts';

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
  mkdirSync(box.home, { recursive: true });
});
afterEach(async () => {
  await box.cleanup();
});

describe('install.json', () => {
  it('writes through a temp name and leaves no temp file', async () => {
    const file = join(box.home, 'install.json');
    await writeInstallRecord(file, { a: 1 });
    await writeInstallRecord(file, { a: 2 });
    expect(await readInstallRecord(file)).toEqual({ a: 2 });
    expect(readdirSync(box.home)).toEqual(['install.json']);
  });

  it('keeps the old file and removes its temp when the rename fails', async () => {
    const target = join(box.home, 'install.json');
    mkdirSync(target); // a rename onto a directory fails
    writeFileSync(join(target, 'keep'), 'x');
    await expect(writeInstallRecord(target, { a: 1 })).rejects.toThrow();
    expect(readdirSync(box.home)).toEqual(['install.json']);
    expect(readFileSync(join(target, 'keep'), 'utf8')).toBe('x');
  });

  it('reads a record with a BOM, and nothing from a missing or broken file', async () => {
    const file = join(box.home, 'install.json');
    expect(await readInstallRecord(file)).toBeUndefined();
    writeFileSync(file, '\uFEFF{"a":1}');
    expect(await readInstallRecord(file)).toEqual({ a: 1 });
    writeFileSync(file, '{"a":');
    expect(await readInstallRecord(file)).toBeUndefined();
    await removeInstallRecord(file);
    await removeInstallRecord(file);
  });

  it('hashes the lock with LF endings', async () => {
    const crlf = join(box.home, 'a.lock');
    const lf = join(box.home, 'b.lock');
    writeFileSync(crlf, 'x\r\ny\r\n');
    writeFileSync(lf, 'x\ny\n');
    expect(await lockSha256(crlf)).toBe(await lockSha256(lf));
  });

  it('follows a key path', () => {
    const record = { lock: { sha256: 'aa' }, n: 1 };
    expect(recordHas(record, ['lock', 'sha256'], 'aa')).toBe(true);
    expect(recordHas(record, ['lock', 'sha256'], 'bb')).toBe(false);
    expect(recordHas(record, ['n', 'x'], undefined)).toBe(false);
    expect(recordHas(undefined, ['lock'], 'aa')).toBe(false);
  });
});
