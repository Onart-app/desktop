import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { writeLauncherExe } from './command-launchers.ts';

const run = promisify(execFile);

/** How a program that ran ended: its exit code and what it printed, whether it succeeded or not. */
async function ended(
  file: string,
  args: string[],
  options: { windowsVerbatimArguments?: boolean } = {},
): Promise<{ code: number; stdout: string }> {
  try {
    const { stdout } = await run(file, args, options);
    return { code: 0, stdout };
  } catch (error) {
    const failed = error as { code: number; stdout: string };
    return { code: failed.code, stdout: failed.stdout };
  }
}
/** The built launcher the repo carries (`apps/cli/launcher`). */
const EXE = join(import.meta.dirname, '..', '..', 'cli', 'launcher', 'onart.exe');

/** The characters a shell or cmd.exe treats as its own, in one argument each. */
const AWKWARD = ['a&b', 'c|d', '50%ONART_UNSET%', 'e^f', 'g!h', '<i>', 'two words', 'q;r', "it's"];

let dir = '';
let exe = '';

beforeAll(async () => {
  if (process.platform !== 'win32') {
    return;
  }
  dir = await mkdtemp(join(tmpdir(), 'onart-exe-'));
  const bin = join(dir, 'a folder');
  await mkdir(bin);
  const main = join(dir, 'main.js');
  await writeFile(
    main,
    `const args = process.argv.slice(2);
if (args[0] === 'exit') process.exit(Number(args[1]));
if (args[0] === 'stdin') {
  let text = '';
  process.stdin.on('data', (chunk) => (text += chunk));
  process.stdin.on('end', () => process.stdout.write('stdin:' + text));
} else {
  process.stdout.write(JSON.stringify({ args, cache: process.env.NODE_COMPILE_CACHE ?? null }));
}`,
  );
  // the studio's own writer lays the exe and its target down, as an install does
  await writeLauncherExe(bin, EXE, {
    nodeExe: process.execPath,
    cliMain: main,
    compileCache: join(dir, 'cc'),
  });
  exe = join(bin, 'onart.exe');
});

afterAll(async () => {
  if (dir !== '') {
    await rm(dir, { recursive: true, force: true });
  }
});

describe.skipIf(process.platform !== 'win32')('onart.exe', () => {
  it('passes every awkward argument through PowerShell as it was typed', async () => {
    const quoted = AWKWARD.map((arg) => `'${arg.replaceAll("'", "''")}'`).join(' ');
    const { stdout } = await run('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `& '${exe}' ${quoted}`,
    ]);
    expect(JSON.parse(stdout)).toEqual({ args: AWKWARD, cache: join(dir, 'cc') });
  });

  it('passes them through cmd.exe, which still runs a quoted ampersand as text', async () => {
    const quoted = AWKWARD.map((arg) => `"${arg}"`).join(' ');
    const { stdout } = await run('cmd.exe', ['/d', '/s', '/c', `""${exe}" ${quoted}"`], {
      windowsVerbatimArguments: true,
    });
    expect(JSON.parse(stdout)).toEqual({ args: AWKWARD, cache: join(dir, 'cc') });
  });

  it('returns the exit code of the CLI, from PowerShell and from cmd.exe', async () => {
    const viaCmd = await ended('cmd.exe', ['/d', '/s', '/c', `""${exe}" exit 4"`], {
      windowsVerbatimArguments: true,
    });
    expect(viaCmd.code).toBe(4);
    const viaPowerShell = await ended('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `& '${exe}' exit 7; exit $LASTEXITCODE`,
    ]);
    expect(viaPowerShell.code).toBe(7);
  });

  it('hands its stdin to the CLI', async () => {
    const child = execFile(exe, ['stdin']);
    child.stdin?.end('from a pipe');
    let out = '';
    child.stdout?.on('data', (chunk: string) => (out += chunk));
    await new Promise((resolve) => child.once('close', resolve));
    expect(out).toBe('stdin:from a pipe');
  });

  it('answers a JSON error when its target file is missing', async () => {
    const bare = join(dir, 'bare');
    await mkdir(bare);
    await copyFile(EXE, join(bare, 'onart.exe'));
    const { code, stdout } = await ended(join(bare, 'onart.exe'), []);
    expect(code).toBe(2);
    expect(JSON.parse(stdout)).toMatchObject({ error: { code: 'INTERNAL' } });
  });
});
