import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

import { parseLlamaHelp } from './llama-flags.ts';

const run = promisify(execFile);

const EXE = join(
  fileURLToPath(new URL('../../../../engines/llama/', import.meta.url)),
  'llama-server.exe',
);

/** Runs `llama-server.exe --help` (offline; it prints the usage and exits, it loads no model). */
const helpOf = async (): Promise<string> => {
  const { stdout, stderr } = await run(EXE, ['--help'], {
    windowsHide: true,
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
    // the help prints and exits, but the CUDA build still looks for devices first: hide them from every test run
    env: { ...process.env, CUDA_VISIBLE_DEVICES: '-1' },
  });
  return `${stdout}\n${stderr}`;
};

/** Whether `flag` is one of the names of an option (`-m,    --model FNAME`) in the help. */
const hasFlag = (help: string, flag: string): boolean =>
  new RegExp(`(^|[\\s,])${flag.replaceAll('-', '\\-')}(?=[\\s,]|$)`, 'm').test(help);

/** The names column of the help: the option's names and value hint, up to the description at column 40. */
const NAMES_WIDTH = 40;

/** The help text of the option that has the name `flag`: its first line and the indented lines after it. */
const section = (help: string, flag: string): string => {
  const lines = help.split(/\r?\n/);
  const start = lines.findIndex(
    (line) => line.startsWith('-') && hasFlag(line.slice(0, NAMES_WIDTH), flag),
  );
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => !line.startsWith(' '));
  return [lines[start] ?? '', ...(end === -1 ? rest : rest.slice(0, end))].join('\n');
};

/**
 * Every flag of the start arguments is checked against the real
 * `llama-server.exe --help` of the pinned build, including the forms of the values. Skipped where the
 * binary is not installed (it is gitignored) or the platform is not Windows.
 */
describe.runIf(process.platform === 'win32' && existsSync(EXE))('llama-server --help', () => {
  it('knows every flag of the start arguments, and the values the spec uses', async () => {
    const help = await helpOf();
    const known = parseLlamaHelp(help);

    for (const flag of [
      '-m',
      '--mmproj',
      '--alias',
      '--host',
      '--port',
      '-c',
      '--reasoning',
      '--sleep-idle-seconds',
      '--no-webui',
      '--no-slots',
      '--slot-save-path',
      '--parallel',
      '-ngl',
      '--fit',
      '--no-mmproj-offload',
      '--device',
      '--jinja',
    ]) {
      expect(hasFlag(help, flag), `${flag} is in the help`).toBe(true);
      expect(known?.flags.has(flag), `${flag} is read by the studio's help parser`).toBe(true);
    }
    expect(section(help, '-ngl')).toMatch(/'all'/); // -ngl all
    expect(section(help, '--fit')).toMatch(/\[on\|off\]/); // --fit on
    expect(section(help, '--reasoning')).toMatch(/\[on\|off/); // --reasoning off
    expect(section(help, '--mmproj-offload')).toMatch(/GPU offloading for multimodal projector/);
    expect(section(help, '--sleep-idle-seconds')).toMatch(/SECONDS/);
    expect(section(help, '--parallel')).toMatch(/slots/);
    expect(section(help, '--device')).toMatch(/none = don't\s+offload/); // --device none
  }, 60_000);
});
