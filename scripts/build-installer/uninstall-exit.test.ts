import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { ROW_FIELDS } from './uninstall/offer.ts';

const scratch = mkdtempSync(join(tmpdir(), 'uninstall-exit-'));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

const put = (file: string, text = 'x'): string => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
};

/** An installed Onart with an engine, caches and files of his, planted as the Sandbox walk plants them. */
const plant = () => {
  const install = join(scratch, 'install');
  const root = join(scratch, 'root');
  const home = join(root, 'engine');
  const data = join(root, 'data');
  put(join(install, 'onart-data.json'), JSON.stringify({ root }));
  put(
    join(home, 'install.json'),
    JSON.stringify({ paths: { home, python: 'p', launch: 'l', comfyDir: 'c', modelPaths: 'm' } }),
  );
  put(join(home, '.venv', 'Scripts', 'python.exe'));
  put(join(home, 'notes.txt'), 'his notes');
  put(join(data, 'config.json'), JSON.stringify({ paths: {} }));
  put(join(data, 'cache', 'thumbs', 't.webp'));
  put(join(data, 'logs', 'a.log'));
  return { install, home, data };
};

/**
 * Runs the removal script as the installer's `nsExec` does: a pipe for each standard stream and the input never closed. It resolves
 * once the process ends by itself; a process that hangs is the test's 30 s timeout.
 */
const run = (args: readonly string[]): Promise<{ code: number | null; out: string; err: string }> =>
  new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [join(import.meta.dirname, 'uninstall', 'offer.ts'), ...args],
      {
        env: { ...process.env, USERPROFILE: join(scratch, 'nobody') },
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, out, err });
    });
  });

describe('the removal script ends by itself, as the uninstaller waits for it', () => {
  it('`list` and `apply` of ticked rows each exit 0 with the input open, and only the ticked rows go', async () => {
    const w = plant();
    const rows = join(scratch, 'out', 'rows.txt');
    expect((await run(['list', '--install', w.install, '--out', rows])).code).toBe(0);
    const fields = readFileSync(rows).toString('utf16le').split('\r\n').slice(0, -1);
    expect(fields.length).toBeGreaterThan(0);
    expect(fields.length % ROW_FIELDS).toBe(0);
    const keys = ['engines'];
    const ticked = join(scratch, 'ticked.txt');
    writeFileSync(
      ticked,
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from(keys.map((key) => `${key}\r\n`).join(''), 'utf16le'),
      ]),
    );
    const result = join(scratch, 'out', 'stayed.txt');
    const args = ['apply', '--install', w.install, '--keys-file', ticked, '--result', result];
    const applied = await run(args);
    expect(applied.code).toBe(0);
    // the result file opens with what really went, in kilobytes: the removal took files away, so it is not zero
    const record = readFileSync(result).subarray(2).toString('utf16le').split('\r\n');
    expect(record[0]).toBe('freed');
    expect(Number(record[1])).toBeGreaterThan(0);
    expect(applied.out.split('\n').filter((line) => line !== '')).toEqual(keys);
    expect(existsSync(join(w.home, '.venv'))).toBe(false);
    expect(existsSync(join(w.home, 'notes.txt'))).toBe(true);
    expect(existsSync(join(w.data, 'config.json'))).toBe(true);
  });

  it('a refusal exits 1 with its message on stderr', async () => {
    const refused = await run(['apply', '--install', 'relative']);
    expect(refused.code).toBe(1);
    expect(refused.err).toContain('--install');
  });
});
