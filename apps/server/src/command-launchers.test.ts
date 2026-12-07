import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { commandLaunchers, writeLauncherExe, writeLaunchers } from './command-launchers.ts';

const run = promisify(execFile);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'onart-launchers-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('commandLaunchers', () => {
  it('quotes a path with a space, a % and a quote, and switches the code page for a path outside ASCII', () => {
    const plain = commandLaunchers({
      nodeExe: 'D:\\Program Files\\node.exe',
      cliMain: "D:\\100%\\it's\\main.ts",
    });
    expect(plain['onart.cmd']).toBe(
      '@echo off\r\nrem Written by Onart; it is rewritten when the install moves.\r\nsetlocal\r\n"D:\\Program Files\\node.exe" "D:\\100%%\\it\'s\\main.ts" %*\r\n',
    );
    expect(plain.onart).toContain("main='D:/100%/it'\\''s/main.ts'");
    expect(plain.onart).not.toContain('\r');
    const cyrillic = commandLaunchers({ nodeExe: 'D:\\node.exe', cliMain: 'D:\\Мої\\main.ts' });
    expect(cyrillic['onart.cmd'].startsWith('@chcp 65001 >nul\r\n')).toBe(true);
  });
});

describe.skipIf(process.platform !== 'win32')('onart.cmd', () => {
  it('runs the CLI entry with the arguments it was given, a quoted one whole', async () => {
    const main = join(dir, 'a folder', 'main.js');
    await mkdir(join(dir, 'a folder'));
    await writeFile(main, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));');
    const bin = join(dir, 'bin');
    await writeLaunchers(bin, commandLaunchers({ nodeExe: process.execPath, cliMain: main }));
    const { stdout } = await run('cmd.exe', [
      '/d',
      '/c',
      join(bin, 'onart.cmd'),
      'status',
      'two words',
    ]);
    expect(JSON.parse(stdout)).toEqual(['status', 'two words']);
  });

  it('keeps the exit code and leaves nothing set in the session that called it', async () => {
    const main = join(dir, 'main.js');
    await writeFile(main, 'process.exit(4);');
    const bin = join(dir, 'bin');
    await writeLaunchers(
      bin,
      commandLaunchers({ nodeExe: process.execPath, cliMain: main, compileCache: join(dir, 'cc') }),
    );
    const caller = join(dir, 'caller.cmd');
    await writeFile(
      caller,
      `@echo off\r\nset NODE_COMPILE_CACHE=\r\ncall "${join(bin, 'onart.cmd')}"\r\necho %errorlevel%[%NODE_COMPILE_CACHE%]\r\n`,
    );
    const { stdout } = await run('cmd.exe', ['/d', '/c', caller]);
    expect(stdout.trim()).toBe('4[]');
  });
});

describe('writeLaunchers', () => {
  it('writes what is missing or differs and leaves a file that already reads right untouched', async () => {
    const files = commandLaunchers({ nodeExe: 'D:\\node.exe', cliMain: 'D:\\main.ts' });
    await writeLaunchers(dir, files);
    const first = await stat(join(dir, 'onart'));
    await writeLaunchers(dir, files);
    expect((await stat(join(dir, 'onart'))).mtimeMs).toBe(first.mtimeMs);
    await writeLaunchers(dir, { ...files, onart: 'changed\n' });
    expect(await readFile(join(dir, 'onart'), 'utf8')).toBe('changed\n');
    expect(await readFile(join(dir, 'onart.cmd'), 'utf8')).toBe(files['onart.cmd']);
  });
});

describe('writeLauncherExe', () => {
  it('puts the exe and the paths it reads beside the other launchers, and rewrites the paths when the install moves', async () => {
    const source = join(dir, 'built.exe');
    await writeFile(source, 'MZ-binary');
    const bin = join(dir, 'bin');
    await mkdir(bin);
    await writeLauncherExe(bin, source, { nodeExe: 'D:\\node.exe', cliMain: 'D:\\main.ts' });
    expect(await readFile(join(bin, 'onart.exe'), 'utf8')).toBe('MZ-binary');
    expect(await readFile(join(bin, 'onart.target'), 'utf8')).toBe('D:\\node.exe\nD:\\main.ts\n\n');
    await writeLauncherExe(bin, source, {
      nodeExe: 'E:\\node.exe',
      cliMain: 'E:\\main.ts',
      compileCache: 'E:\\cc',
    });
    expect(await readFile(join(bin, 'onart.target'), 'utf8')).toBe(
      'E:\\node.exe\nE:\\main.ts\nE:\\cc\n',
    );
  });
});
