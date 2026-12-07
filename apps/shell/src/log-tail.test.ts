import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fileLogTail, lastLines } from './log-tail.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shell-log-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('lastLines', () => {
  it('keeps the last lines, without empty ones, and CRLF as LF', () => {
    expect(lastLines('a\r\n\r\nb\nc\n', 2, false)).toBe('b\nc');
  });

  it('drops the first line when the text was cut in the middle of the file', () => {
    expect(lastLines('rt of a line\nb\nc', 10, true)).toBe('b\nc');
    expect(lastLines('whole\nb', 10, false)).toBe('whole\nb');
  });
});

describe('fileLogTail', () => {
  it('reads the end of a short log whole', async () => {
    const file = join(dir, 'server-console.log');
    writeFileSync(file, 'one\ntwo\nthree\n');
    expect(await fileLogTail().tail(file)).toBe('one\ntwo\nthree');
  });

  it('reads only the last 40 lines of a long log', async () => {
    const file = join(dir, 'long.log');
    writeFileSync(file, Array.from({ length: 100 }, (_, i) => `line ${String(i + 1)}`).join('\n'));
    const lines = (await fileLogTail().tail(file)).split('\n');
    expect(lines).toHaveLength(40);
    expect(lines[0]).toBe('line 61');
    expect(lines.at(-1)).toBe('line 100');
  });

  it('reads at most the last 16 KB of a huge log and drops the cut first line', async () => {
    const file = join(dir, 'huge.log');
    writeFileSync(file, `${'x'.repeat(200_000)}\nlast line\n`);
    const text = await fileLogTail().tail(file);
    expect(text).toBe('last line');
  });

  it('answers an empty tail for a missing file', async () => {
    expect(await fileLogTail().tail(join(dir, 'nope.log'))).toBe('');
  });
});
