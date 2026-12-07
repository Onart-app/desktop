import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { nodeLauncherRunner } from './launcher-runner.ts';

let dir: string;

/** A script standing in for the launcher; the runner runs it on this very Node. */
const script = (name: string, body: string): string => {
  const file = join(dir, name);
  writeFileSync(file, body);
  return file;
};

const runner = (launcherMain: string) =>
  nodeLauncherRunner({ nodeExe: process.execPath, launcherMain, cwd: dir });

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'shell-runner-'));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('nodeLauncherRunner', () => {
  it('runs `<launcher> <command> <args>` and hands back stdout, stderr and the exit code', async () => {
    const main = script(
      'echo.mjs',
      `console.log(JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }));
       console.error('a human line');`,
    );
    const run = await runner(main).run('up', ['--data-dir', 'D', '--port', '9300'], 20_000);

    expect(run).toMatchObject({ exitCode: 0, timedOut: false, stderr: 'a human line\n' });
    expect(JSON.parse(run.stdout)).toEqual({
      argv: ['up', '--data-dir', 'D', '--port', '9300'],
      cwd: dir,
    });
  });

  it('reports a failing launcher by its exit code', async () => {
    const main = script('fail.mjs', `console.log('{"error":{}}'); process.exitCode = 4;`);
    expect(await runner(main).run('status', [], 20_000)).toMatchObject({
      exitCode: 4,
      stdout: '{"error":{}}\n',
      timedOut: false,
    });
  });

  it('ends a launcher that outlives the limit and says so', async () => {
    const main = script('hang.mjs', `setInterval(() => undefined, 1000);`);
    const started = Date.now();
    const run = await runner(main).run('up', [], 400);

    expect(run.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(15_000);
  });

  it('reports a node.exe that cannot start instead of throwing', async () => {
    const missing = nodeLauncherRunner({
      nodeExe: join(dir, 'no-such-node.exe'),
      launcherMain: join(dir, 'x.mjs'),
      cwd: dir,
    });
    const run = await missing.run('up', [], 5000);
    expect(run).toMatchObject({ exitCode: null, stdout: '', timedOut: false });
    expect(run.stderr).toMatch(/ENOENT/);
  });

  it('does not wait for a grandchild that keeps the pipes open', async () => {
    const main = script(
      'grandchild.mjs',
      `import { spawn } from 'node:child_process';
       import { tmpdir } from 'node:os';
       const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], {
         stdio: 'inherit', detached: true, cwd: tmpdir() });
       child.unref();
       console.log(JSON.stringify({ state: 'running', pid: 1, grandchild: child.pid }));`,
    );
    const started = Date.now();
    const run = await runner(main).run('up', [], 30_000);
    const elapsed = Date.now() - started;
    // The grandchild is ours (its PID is in the output): end it, by that PID only.
    const { grandchild } = JSON.parse(run.stdout) as { grandchild: number };
    process.kill(grandchild);

    expect(run.exitCode).toBe(0);
    expect(elapsed).toBeLessThan(10_000);
  });
});
