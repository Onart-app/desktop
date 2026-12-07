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

import { afterEach, describe, expect, it } from 'vitest';

import { openLogs, pruneRotatedLogs, rotateLog } from './logger.ts';

const dirs: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'logs-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('rotateLog', () => {
  it('renames a log over the limit with a UTC timestamp and keeps it', () => {
    const file = join(tempDir(), 'studio.log');
    writeFileSync(file, 'x'.repeat(100));
    const rotated = rotateLog(file, 50, new Date('2026-10-17T08:09:10.123Z'));
    expect(rotated).toBe(file.replace('studio.log', 'studio-20261017T080910Z.log'));
    expect(existsSync(file)).toBe(false);
    expect(existsSync(rotated ?? '')).toBe(true);
  });

  it('keeps the log and appends to it when the rename fails, instead of failing the start', () => {
    const dir = tempDir();
    const file = join(dir, 'studio.log');
    writeFileSync(file, 'x'.repeat(100));
    // a folder with content where the rotated name would go makes the rename fail, as a log another program holds does
    const taken = join(dir, 'studio-20261017T080910Z.log');
    mkdirSync(taken);
    writeFileSync(join(taken, 'inside'), 'y');

    expect(rotateLog(file, 50, new Date('2026-10-17T08:09:10.123Z'))).toBeUndefined();
    expect(existsSync(file)).toBe(true);
  });

  it('leaves a log at or under the limit and a missing one alone', () => {
    const dir = tempDir();
    const file = join(dir, 'studio.log');
    expect(rotateLog(file, 50)).toBeUndefined();
    writeFileSync(file, 'x'.repeat(50));
    expect(rotateLog(file, 50)).toBeUndefined();
    expect(readdirSync(dir)).toEqual(['studio.log']);
  });
});

describe('pruneRotatedLogs', () => {
  it('keeps the newest rotated copies of studio.log and nothing else is touched', () => {
    const dir = tempDir();
    const stamps = [
      '20261001T000000Z',
      '20261002T000000Z',
      '20261003T000000Z',
      '20261004T000000Z',
      '20261005T000000Z',
    ];
    for (const stamp of stamps) {
      writeFileSync(join(dir, `studio-${stamp}.log`), 'old');
    }
    writeFileSync(join(dir, 'studio.log'), 'live');
    writeFileSync(join(dir, 'server-console.log'), 'other');

    pruneRotatedLogs(join(dir, 'studio.log'), 3);

    expect(readdirSync(dir).sort()).toEqual([
      'server-console.log',
      'studio-20261003T000000Z.log',
      'studio-20261004T000000Z.log',
      'studio-20261005T000000Z.log',
      'studio.log',
    ]);
  });
});

describe('openLogs', () => {
  it('starts a new studio.log beside the rotated one when the old is over 10 MB', async () => {
    const dir = tempDir();
    const logsDir = join(dir, 'logs');
    const old = join(logsDir, 'studio.log');
    mkdirSync(logsDir);
    writeFileSync(old, Buffer.alloc(10 * 1024 * 1024 + 1));
    const logs = openLogs(dir);
    logs.logger.info('fresh');
    await logs.close();
    const names = readdirSync(logsDir).sort();
    expect(names).toHaveLength(2);
    expect(names.some((name) => /^studio-\d{8}T\d{6}Z\.log$/.test(name))).toBe(true);
  });

  it('rotates while it runs when a line takes it past the bound, keeps the newest three and loses no line', async () => {
    const dir = tempDir();
    const logs = openLogs(dir, 'info', 300);
    const total = 60;
    for (let i = 0; i < total; i += 1) {
      logs.logger.info({ n: i }, 'a line of the run');
    }
    await logs.close();

    const logsDir = join(dir, 'logs');
    const names = readdirSync(logsDir).sort();
    expect(names.filter((name) => /^studio-\d{8}T\d{6}Z\.log$/.test(name))).toHaveLength(3);
    expect(names).toContain('studio.log');
    // the names sort oldest first (the stamps, then the live file): what stays is the newest lines, whole and without a gap
    const kept = names.flatMap((name) =>
      readFileSync(join(logsDir, name), 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => (JSON.parse(line) as { n: number }).n),
    );
    expect(kept.at(-1)).toBe(total - 1);
    expect(kept).toEqual(Array.from({ length: kept.length }, (_, i) => total - kept.length + i));
  });
});
