import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeLogTail } from './log-tail.ts';

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'infra-log-tail-'));
  file = join(dir, 'llm.log');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeLogTail', () => {
  it('reads from the offset to the end, so an older run is not read', async () => {
    const old = 'old run: cudaMalloc failed\n';
    await writeFile(file, `${old}new run: ready\n`);

    expect(await makeLogTail().tail(file, old.length, 10_000)).toBe('new run: ready\n');
    expect(await makeLogTail().tail(file, 0, 10_000)).toContain('cudaMalloc failed');
  });

  it('keeps the last maxBytes of a longer span', async () => {
    await writeFile(file, `${'a'.repeat(100)}END`);

    expect(await makeLogTail().tail(file, 0, 10)).toBe('aaaaaaaEND');
    expect(await makeLogTail().tail(file, 95, 10)).toBe('aaaaaEND');
  });

  it('decodes UTF-8 and survives a window that cuts a character', async () => {
    const text = 'Помилка: out of memory'; // multi-byte letters as data
    await writeFile(file, text);

    expect(await makeLogTail().tail(file, 0, 1000)).toBe(text);
    expect(await makeLogTail().tail(file, 0, 15)).toMatch(/: out of memory$/);
  });

  it.each([
    ['a missing file', 'missing.log', 0, 100],
    ['an offset at the end', 'llm.log', 5, 100],
    ['an offset past the end (rotated)', 'llm.log', 500, 100],
    ['no room', 'llm.log', 0, 0],
  ])('gives an empty text for %s', async (_name, name, offset, max) => {
    await writeFile(file, 'hello');

    expect(await makeLogTail().tail(join(dir, name), offset, max)).toBe('');
  });
});
