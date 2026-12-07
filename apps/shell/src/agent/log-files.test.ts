import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { LOG_TAIL_BYTES, readLogTail } from './log-files.ts';

// Under .cache, never C: (the temp folder of the Windows user).
const dir = mkdtempSync(
  join(import.meta.dirname, '..', '..', '..', '..', '.cache', 'tmp-agent-logs-'),
);
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('readLogTail', () => {
  it('returns the last lines, dropping blank ones', async () => {
    const file = join(dir, 'a.log');
    writeFileSync(file, 'one\ntwo\n\nthree\nfour\n');
    expect(await readLogTail(file, 2)).toBe('three\nfour');
    expect(await readLogTail(file, 50)).toBe('one\ntwo\nthree\nfour');
  });

  it('reads only the end of a big file and drops the cut first line', async () => {
    const file = join(dir, 'big.log');
    const line = `${'x'.repeat(99)}\n`;
    writeFileSync(file, line.repeat(Math.ceil((LOG_TAIL_BYTES * 2) / line.length)) + 'last\n');
    const text = await readLogTail(file, 100_000);
    expect(text.endsWith('last')).toBe(true);
    expect(text.length).toBeLessThanOrEqual(LOG_TAIL_BYTES);
    expect(text.split('\n').every((l) => l === 'last' || l.length === 99)).toBe(true);
  });

  it('is an empty text for a missing file or a folder', async () => {
    expect(await readLogTail(join(dir, 'nope.log'), 10)).toBe('');
    expect(await readLogTail(dir, 10)).toBe('');
  });
});
