import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFileRevealer } from './file-revealer.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-revealer-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeFileRevealer', () => {
  it('launches explorer.exe with /select,<path> as ONE argument', async () => {
    const file = join(dir, 'a b & c.png');
    writeFileSync(file, 'x');
    const calls: [string, readonly string[]][] = [];

    await makeFileRevealer((command, args) => calls.push([command, args])).reveal(file);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toMatch(/explorer\.exe$/u);
    expect(calls[0]?.[1]).toEqual([`/select,${file}`]);
  });

  it('refuses a missing file, a folder and a relative path without launching', async () => {
    const calls: unknown[] = [];
    const revealer = makeFileRevealer((...args) => calls.push(args));
    mkdirSync(join(dir, 'folder'));

    for (const path of [join(dir, 'gone.png'), join(dir, 'folder'), 'relative.png']) {
      await expect(revealer.reveal(path)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    expect(calls).toEqual([]);
  });
});
