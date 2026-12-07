import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { afterAll, describe, expect, it } from 'vitest';

import { appExe, buildAppLauncher } from './build.ts';

const REPO = join(import.meta.dirname, '..', '..');
const scratch = mkdtempSync(join(tmpdir(), 'app-launcher-'));

/** A repo in miniature: the real exe (built here), this Node as the repo's node.exe and a `shell-dev.ts` that records what it got. */
const sandbox = (script: string): { exe: string; root: string } => {
  const root = mkdtempSync(join(scratch, 'repo-'));
  mkdirSync(join(root, 'scripts', 'app-launcher'), { recursive: true });
  mkdirSync(join(root, 'node_modules', '.bin'), { recursive: true });
  const exe = appExe(root);
  buildAppLauncher(REPO, exe);
  copyFileSync(process.execPath, join(root, 'node_modules', '.bin', 'node.exe'));
  writeFileSync(join(root, 'scripts', 'shell-dev.ts'), script);
  return { exe, root };
};

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('Onart.exe', () => {
  it('runs shell-dev.ts hidden with the shortcut’s arguments byte for byte, TEMP inside the repo, and passes its answer through', () => {
    const { exe, root } = sandbox(`
      import { writeFileSync } from 'node:fs';
      writeFileSync(process.env.TEMP + '/seen.json', JSON.stringify({ args: process.argv.slice(2), tmp: process.env.TMP, exe: process.env.ONART_APP_EXE, cwd: process.cwd() }));
      process.stdout.write('{"started":true}\\n');
    `);
    const ran = spawnSync(exe, ['--data-dir', 'E:\\a b\\data', '--agent-port', '9260'], {
      encoding: 'utf8',
      env: { ...process.env, ONART_LAUNCHER_QUIET: '1' },
    });
    expect(ran.status).toBe(0);
    expect(ran.stdout).toBe('{"started":true}\n');
    const seen = JSON.parse(readFileSync(join(root, '.cache', 'tmp', 'seen.json'), 'utf8')) as {
      args: string[];
      tmp: string;
      exe: string;
      cwd: string;
    };
    expect(seen.args).toEqual(['--data-dir', 'E:\\a b\\data', '--agent-port', '9260']);
    expect(seen.tmp).toBe(join(root, '.cache', 'tmp'));
    expect(seen.exe).toBe(exe);
    expect(seen.cwd).toBe(root);
  });

  it('returns the script’s exit code and its message, and shows no box when the caller reads the answer', () => {
    const { exe } = sandbox(
      `process.stderr.write('shell-dev: no electron\\n'); process.exitCode = 3;`,
    );
    const ran = spawnSync(exe, [], {
      encoding: 'utf8',
      env: { ...process.env, ONART_LAUNCHER_QUIET: '1' },
    });
    expect(ran.status).toBe(3);
    expect(ran.stderr).toContain('shell-dev: no electron');
  });
});
