import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createShellLog } from './shell-log.ts';
import { openShellLogFile, rotateLog } from './shell-log-file.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shell-log-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('rotateLog', () => {
  it('leaves a missing or small file alone', () => {
    const file = join(dir, 'main.log');
    expect(rotateLog(file, 10)).toBeUndefined();
    writeFileSync(file, '12345');
    expect(rotateLog(file, 10)).toBeUndefined();
    expect(readdirSync(dir)).toEqual(['main.log']);
  });

  it('renames a file over the limit to main-<UTC stamp>.log and deletes nothing', () => {
    const file = join(dir, 'main.log');
    writeFileSync(file, 'x'.repeat(11));
    const rotated = rotateLog(file, 10, new Date(Date.UTC(2026, 9, 19, 12, 30, 5, 123)));
    expect(rotated).toBe(join(dir, 'main-20261019T123005Z.log'));
    expect(existsSync(file)).toBe(false);
    expect(readFileSync(rotated ?? '', 'utf8')).toBe('x'.repeat(11));
  });
});

describe('openShellLogFile', () => {
  it('makes the folder, appends line after line, and keeps what was there', () => {
    const file = join(dir, 'shell', 'logs', 'main.log');
    const first = openShellLogFile(file);
    first.append('one\n');
    const second = openShellLogFile(file);
    second.append('two\n');
    expect(readFileSync(file, 'utf8')).toBe('one\ntwo\n');
  });

  it('starts a new file when the old one is over the limit', () => {
    const file = join(dir, 'main.log');
    writeFileSync(file, 'x'.repeat(20));
    openShellLogFile(file, 10, new Date(Date.UTC(2026, 0, 2, 3, 4, 5))).append('fresh\n');
    expect(readFileSync(file, 'utf8')).toBe('fresh\n');
    expect(readdirSync(dir).sort()).toEqual(['main-20260102T030405Z.log', 'main.log']);
  });

  it('keeps only the newest three rotated logs when it opens, and nothing else is touched', () => {
    const file = join(dir, 'main.log');
    const stamps = [
      '20260101T000000Z',
      '20260102T000000Z',
      '20260103T000000Z',
      '20260104T000000Z',
      '20260105T000000Z',
    ];
    for (const stamp of stamps) {
      writeFileSync(join(dir, `main-${stamp}.log`), 'old');
    }
    writeFileSync(file, 'live\n');
    writeFileSync(join(dir, 'other.log'), 'other');

    openShellLogFile(file);

    expect(readdirSync(dir).sort()).toEqual([
      'main-20260103T000000Z.log',
      'main-20260104T000000Z.log',
      'main-20260105T000000Z.log',
      'main.log',
      'other.log',
    ]);
  });

  it('rotates while it runs when a line takes it past the bound: the line is in the old copy, three copies stay', () => {
    const file = join(dir, 'main.log');
    const log = openShellLogFile(file, 10);
    for (let line = 0; line < 6; line += 1) {
      log.append(`line ${String(line)} is long\n`);
    }
    const copies = readdirSync(dir).filter((name) => name !== 'main.log');
    expect(copies).toHaveLength(3);
    expect(existsSync(file)).toBe(false); // the last line took it past the bound too
    const kept = copies
      .sort()
      .map((name) => readFileSync(join(dir, name), 'utf8'))
      .join('');
    expect(kept).toBe('line 3 is long\nline 4 is long\nline 5 is long\n');
  });

  it('feeds the shell log, which drops what cannot be written', () => {
    const file = join(dir, 'main.log');
    createShellLog(openShellLogFile(file)).info('start', { port: 9240 });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ msg: 'start', port: 9240 });
    // A folder where the file should be: every append fails and is dropped.
    const blocked = join(dir, 'blocked.log');
    mkdirSync(blocked);
    expect(() => {
      createShellLog(openShellLogFile(blocked)).error('x');
    }).not.toThrow();
  });
});
