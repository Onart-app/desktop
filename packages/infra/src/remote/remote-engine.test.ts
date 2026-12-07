import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sweepRemoteOutputs } from './remote-engine.ts';

/** The moment the studio started, in these cases; a file written before it is a crash's leftover, one written after is this run's. */
const STARTED = Date.parse('2021-01-01T00:00:00Z');
const BEFORE = new Date('2020-01-01T00:00:00Z');
const AFTER = new Date('2022-01-01T00:00:00Z');

/** Writes a file last written at `when`. */
const writeAt = (path: string, text: string, when: Date): void => {
  writeFileSync(path, text);
  utimesSync(path, when, when);
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-remote-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('sweepRemoteOutputs', () => {
  it('removes the pictures a crash left under a job’s name, with or without the write’s temp suffix, and nothing else', async () => {
    const jobDir = join(dir, 'output', 'onart');
    mkdirSync(join(jobDir, 'keep'), { recursive: true });
    writeAt(join(jobDir, 'job_0123456789_00001_.png'), 'filed, no frame took it', BEFORE);
    writeAt(join(jobDir, 'job_0123456789_00001_.png.0a1b2c3d.part'), 'cut short', BEFORE);
    writeAt(join(jobDir, 'photo.png'), 'not ours', BEFORE);
    writeAt(join(jobDir, 'job_not-an-id_00001_.png'), 'not a job id', BEFORE);
    writeAt(join(jobDir, 'notes.0a1b2c3d.part'), 'a temp of another file', BEFORE);
    writeAt(join(jobDir, 'keep', 'job_0123456789_00001_.png'), 'inside a folder', BEFORE);
    writeAt(join(dir, 'output', 'job_0123456789_00001_.png'), 'outside the prefix', BEFORE);

    expect(await sweepRemoteOutputs(dir, STARTED)).toBe(2);

    expect(readdirSync(jobDir).sort()).toEqual([
      'job_not-an-id_00001_.png',
      'keep',
      'notes.0a1b2c3d.part',
      'photo.png',
    ]);
    expect(existsSync(join(jobDir, 'keep', 'job_0123456789_00001_.png'))).toBe(true);
    expect(existsSync(join(dir, 'output', 'job_0123456789_00001_.png'))).toBe(true);
  });

  it('keeps a job’s picture written since the studio started: a job of this run takes it', async () => {
    const jobDir = join(dir, 'output', 'onart');
    mkdirSync(jobDir, { recursive: true });
    writeAt(join(jobDir, 'job_0123456789_00001_.png'), 'a job of this run', AFTER);

    expect(await sweepRemoteOutputs(dir, STARTED)).toBe(0);
    expect(existsSync(join(jobDir, 'job_0123456789_00001_.png'))).toBe(true);
  });

  it('never fails a start: no output folder removes nothing', async () => {
    expect(await sweepRemoteOutputs(join(dir, 'gone'), STARTED)).toBe(0);
  });
});
