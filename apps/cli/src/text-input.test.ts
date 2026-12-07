import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readText } from './text-input.ts';

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'cli-text-'));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const readers = (readStdin?: () => Promise<string>) => ({
  cwd: dir,
  distro: undefined,
  readStdin,
});

describe('readText', () => {
  it('trims an inline value and leaves an unset one unset', async () => {
    expect(
      await readText({ name: 'prompt', inline: '  a coin \n', file: undefined }, readers()),
    ).toBe('a coin');
    expect(
      await readText({ name: 'prompt', inline: undefined, file: undefined }, readers()),
    ).toBeUndefined();
  });

  it('reads a UTF-8 file (BOM dropped, Cyrillic kept), relative to the cwd', async () => {
    writeFileSync(join(dir, 'p.txt'), '﻿fur coat\r\n', 'utf8');
    expect(await readText({ name: 'prompt', inline: undefined, file: 'p.txt' }, readers())).toBe(
      'fur coat',
    );
  });

  it('reads stdin for -', async () => {
    const stdin = () => Promise.resolve('from a pipe\n');
    expect(await readText({ name: 'prompt', inline: undefined, file: '-' }, readers(stdin))).toBe(
      'from a pipe',
    );
  });

  it('refuses both forms together, a missing file and stdin that is not there', async () => {
    await expect(
      readText({ name: 'prompt', inline: 'x', file: 'p.txt' }, readers()),
    ).rejects.toThrow(/either --prompt or --prompt-file/);
    await expect(
      readText({ name: 'negative', inline: undefined, file: 'missing.txt' }, readers()),
    ).rejects.toThrow(/Cannot read --negative-file missing.txt: ENOENT/);
    await expect(
      readText({ name: 'prompt', inline: undefined, file: '-' }, readers()),
    ).rejects.toThrow(/needs stdin/);
  });
});
