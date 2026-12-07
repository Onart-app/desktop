import { execFile, execFileSync, execSync, spawn, spawnSync } from 'node:child_process';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { copyFile, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { comfyHomeOf, denySpawns, denyWrites, enginesFolderOf } from './engines-untouched.ts';

import type { EnginesGuard } from './engines-untouched.ts';

/** The guard works on a decoy folder of the test's own: the real engines folder is never written, not even to prove the guard. */
let box: string;
let decoy: string;
let outside: string;
let guard: EnginesGuard;

beforeEach(() => {
  box = mkdtempSync(join(tmpdir(), 'engines-untouched-'));
  decoy = join(box, 'engines');
  outside = join(box, 'elsewhere');
  mkdirSync(join(decoy, 'llama'), { recursive: true });
  mkdirSync(outside);
  writeFileSync(join(decoy, 'llama', 'llama-server.exe'), '11620');
  guard = denyWrites([decoy]);
});

afterEach(() => {
  guard.restore();
  rmSync(box, { recursive: true, force: true });
});

describe('the guard of the real engines folder', () => {
  it('refuses what a llama.cpp update does there: its work folder, its zips, the switch, the clean-up', async () => {
    const work = join(decoy, 'llama-b12327.part');
    await expect(rm(work, { recursive: true, force: true })).rejects.toThrow(/real engines folder/);
    await expect(mkdir(join(work, 'zips'), { recursive: true })).rejects.toThrow();
    await expect(writeFile(join(decoy, 'zip.part'), 'x')).rejects.toThrow();
    await expect(rename(join(decoy, 'llama'), join(decoy, 'llama-b11620'))).rejects.toThrow();
    await expect(rename(join(outside), join(decoy, 'moved-in'))).rejects.toThrow();
    await expect(
      copyFile(join(decoy, 'llama', 'llama-server.exe'), join(decoy, 'copy')),
    ).rejects.toThrow();
    await expect(open(join(decoy, 'zip.part'), 'w')).rejects.toThrow();
    expect(() => createWriteStream(join(decoy, 'zip.part'))).toThrow();
    expect(() => {
      mkdirSync(join(decoy, 'comfy-v1'));
    }).toThrow();
    expect(() => {
      rmSync(join(decoy, 'llama'), { recursive: true });
    }).toThrow();
    expect(readdirSync(decoy)).toEqual(['llama']);
    expect(readFileSync(join(decoy, 'llama', 'llama-server.exe'), 'utf8')).toBe('11620');
  });

  it('judges the path a call means: a relative one and one with ".." or doubled separators', async () => {
    const hits = [
      join(decoy, '..', 'engines', 'a'),
      `${decoy}//b`,
      join(decoy, 'llama', '..', 'c'),
      relative(process.cwd(), join(decoy, 'd')),
    ];
    for (const path of hits) {
      await expect(writeFile(path, 'x')).rejects.toThrow(/real engines folder/);
    }
    await expect(writeFile(join(decoy, '..', 'engines-not', 'e'), 'x')).rejects.toThrow(/ENOENT/);
  });

  it('records each refusal, also one the caller swallows', async () => {
    await rm(join(decoy, 'llama-b1.part'), { force: true }).catch(() => undefined);
    expect(guard.hits).toEqual([`rm ${join(decoy, 'llama-b1.part')}`]);
  });

  it('lets reads through, and writes anywhere else', async () => {
    expect(await readFile(join(decoy, 'llama', 'llama-server.exe'), 'utf8')).toBe('11620');
    await (await open(join(decoy, 'llama', 'llama-server.exe'), 'r')).close();
    await writeFile(join(outside, 'a.txt'), 'a');
    await copyFile(join(decoy, 'llama', 'llama-server.exe'), join(outside, 'b.txt'));
    await rename(join(outside, 'a.txt'), join(outside, 'c.txt'));
    expect(readdirSync(outside).sort()).toEqual(['b.txt', 'c.txt']);
    expect(guard.hits).toEqual([]);
  });

  it('puts the calls back when it is restored', async () => {
    guard.restore();
    await writeFile(join(decoy, 'ok.txt'), 'ok');
    expect(existsSync(join(decoy, 'ok.txt'))).toBe(true);
  });
});

describe('the guard of the real ComfyUI home', () => {
  it('refuses a program that names it as its python, its script, its shell line or its working folder, and lets any other start', async () => {
    const home = join(decoy, 'comfy');
    const spawns = denySpawns([home]);
    try {
      expect(() => spawn(join(home, '.venv', 'Scripts', 'python.exe'), ['launch.py'])).toThrow(
        /real engine/,
      );
      expect(() => spawnSync(process.execPath, [join(home, 'launch.py')])).toThrow(/real engine/);
      expect(() => execFileSync(process.execPath, ['-v'], { cwd: home })).toThrow(/real engine/);
      expect(() => execSync(`"${join(home, 'python.exe')}" -V`)).toThrow(/real engine/);
      expect(() => promisify(execFile)(process.execPath, [join(home, 'x.js')])).toThrow(
        /real engine/,
      );
      expect(spawns.hits).toHaveLength(5);
      // elsewhere a program starts as it always did, and a promisified call keeps the shape of its answer
      const answer = await promisify(execFile)(process.execPath, ['-p', '6*7'], { cwd: outside });
      expect(answer.stdout.trim()).toBe('42');
      expect(spawns.hits).toHaveLength(5);
    } finally {
      spawns.restore();
    }
    // restored: the call is made again (the working folder is not there, which is the call's own failure, not the guard's)
    expect(spawnSync(process.execPath, ['-v'], { cwd: home }).error?.message).toMatch(/ENOENT/);
  });
});

describe('the engines folder of a repository', () => {
  it('is the main tree’s: a linked tree names it through its .git file', () => {
    const main = join(box, 'main');
    const linked = join(box, 'linked');
    mkdirSync(join(main, '.git', 'worktrees', 'lane'), { recursive: true });
    mkdirSync(linked);
    writeFileSync(join(linked, '.git'), `gitdir: ${join(main, '.git', 'worktrees', 'lane')}\n`);
    expect(enginesFolderOf(main)).toBe(join(main, 'engines'));
    expect(enginesFolderOf(linked)).toBe(join(main, 'engines'));
    expect(comfyHomeOf(linked)).toBe(join(main, 'engines', 'comfy'));
  });
});
