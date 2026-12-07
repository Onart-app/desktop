import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { stageInputs, sweepEngineInputs, sweepEngineOutputs } from './stage-inputs.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-stage-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const shaOf = (bytes: string): string => createHash('sha256').update(bytes).digest('hex');

describe('stageInputs', () => {
  it('copies an input under its name and leaves no .part', async () => {
    const source = join(dir, 'ref.png');
    writeFileSync(source, 'picture');
    const inputDir = join(dir, 'engine', 'input');

    await stageInputs([{ name: 'a.png', source, sha256: shaOf('picture') }], inputDir);

    expect(readdirSync(inputDir)).toEqual(['a.png']);
  });

  it('removes its temp copy when the rename fails', async () => {
    const source = join(dir, 'ref.png');
    writeFileSync(source, 'picture');
    const inputDir = join(dir, 'input');
    // a folder already holds the final name: the rename fails, as a refused write would
    mkdirSync(join(inputDir, 'a.png', 'inside'), { recursive: true });

    await expect(
      stageInputs([{ name: 'a.png', source, sha256: shaOf('picture') }], inputDir),
    ).rejects.toThrow();

    expect(readdirSync(inputDir)).toEqual(['a.png']);
  });
});

describe('sweepEngineInputs', () => {
  it('removes what jobs staged and leaves any other file, folders and their files', async () => {
    const inputDir = join(dir, 'input');
    const staged = `${'a'.repeat(64)}.png`;
    mkdirSync(join(inputDir, 'keep'), { recursive: true });
    writeFileSync(join(inputDir, staged), 'x');
    writeFileSync(join(inputDir, `${staged}.0a1b2c3d.part`), 'y');
    writeFileSync(join(inputDir, 'photo.png'), 'not ours');
    writeFileSync(join(inputDir, 'keep', 'inner.png'), 'z');

    expect(await sweepEngineInputs(dir)).toBe(2);

    expect(readdirSync(inputDir).sort()).toEqual(['keep', 'photo.png']);
    expect(existsSync(join(inputDir, 'keep', 'inner.png'))).toBe(true);
  });

  it('never fails a start: no input folder, or a file in its place, removes nothing', async () => {
    expect(await sweepEngineInputs(dir)).toBe(0);
    writeFileSync(join(dir, 'input'), 'not a folder');
    expect(await sweepEngineInputs(dir)).toBe(0);
  });
});

describe('sweepEngineOutputs', () => {
  it('removes the pictures jobs left under the output prefix and leaves any other file, folders and other output folders', async () => {
    const outputDir = join(dir, 'output');
    const jobDir = join(outputDir, 'onart');
    mkdirSync(join(jobDir, 'keep'), { recursive: true });
    writeFileSync(join(jobDir, 'job_0123456789_00001_.png'), 'x');
    writeFileSync(join(jobDir, 'job_0123456789_00002_.png'), 'y');
    writeFileSync(join(jobDir, 'photo.png'), 'not ours');
    writeFileSync(join(jobDir, 'job_not-an-id_00001_.png'), 'not an id');
    writeFileSync(join(jobDir, 'keep', 'job_0123456789_00001_.png'), 'inside a folder');
    writeFileSync(join(outputDir, 'job_0123456789_00001_.png'), 'outside the prefix');

    expect(await sweepEngineOutputs(dir)).toBe(2);

    expect(readdirSync(jobDir).sort()).toEqual(['job_not-an-id_00001_.png', 'keep', 'photo.png']);
    expect(existsSync(join(jobDir, 'keep', 'job_0123456789_00001_.png'))).toBe(true);
    expect(existsSync(join(outputDir, 'job_0123456789_00001_.png'))).toBe(true);
  });

  it('never fails a start: no output folder removes nothing', async () => {
    expect(await sweepEngineOutputs(dir)).toBe(0);
  });
});
