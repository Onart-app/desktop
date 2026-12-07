/**
 * One manual smoke run of the release bundle, outside the gate. On the repo's
 * Node 26, after `node scripts/build-app.ts --out <dir>`:

 *   node scripts/smoke-app.ts [--out <dir>] [--port 9391]

 * With the bundle's own `node/node.exe`: `server/launcher.mjs up --port <p> --data-dir <scratch>`
 * -> `GET /health` answers with the bundle's version and the PID `up` reported -> sharp loads
 * and encodes a WebP from the bundle's `node_modules` -> `down` -> that PID is gone. Then no
 * text file of the bundle names the repo's path. The scratch data dir is `.cache/tmp/build-app/
 * data` (created and deleted here; its config.json moves the engine port off the user's 9241).
 * Never touches `data/run/studio.pid` or port 9240. Exit codes: 0 passed, 1 failed, 10 not Node 26.
 */
import './node-guard.ts';

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { findRepoPaths } from './build-app/steps.ts';
import { check, runSmoke, until } from './harness/smoke.ts';

const REPO = resolve(import.meta.dirname, '..');

/** Whether a process with `pid` exists (signal 0 only probes). */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const gone = (pid: number, withinMs: number): Promise<boolean> =>
  until(() => !alive(pid), withinMs);

const run = async (out: string, port: number, dataDir: string): Promise<void> => {
  const node = join(out, 'node', 'node.exe');
  const launcher = join(out, 'server', 'launcher.mjs');
  const flags = ['--port', String(port), '--data-dir', dataDir];
  const launch = (command: string): { pid: number } =>
    JSON.parse(execFileSync(node, [launcher, command, ...flags], { encoding: 'utf8' })) as {
      pid: number;
    };
  const version = (
    JSON.parse(readFileSync(join(out, 'server', 'runtime-layout.json'), 'utf8')) as {
      version: string;
    }
  ).version;

  const up = launch('up');
  try {
    const health = (await (await fetch(`http://127.0.0.1:${String(port)}/health`)).json()) as {
      ok: boolean;
      version: string;
      pid: number;
    };
    check(health.ok && health.version === version, `/health answers, version ${health.version}`);
    check(health.pid === up.pid, `/health pid ${String(health.pid)} is the one up reported`);
    if (existsSync(join(out, 'web', 'dist', 'index.html'))) {
      const spa = await fetch(`http://127.0.0.1:${String(port)}/app/`);
      check(spa.status === 200, `/app/ serves the bundled SPA (${String(spa.status)})`);
    }
    // Run from <out>/server with the bare specifier, the way the bundle itself imports sharp.
    const script = `const { default: sharp } = await import('sharp');
const webp = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } }).webp().toBuffer();
process.stdout.write(webp.subarray(0, 4).toString('latin1') + webp.subarray(8, 12).toString('latin1'));`;
    const magic = execFileSync(node, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
      cwd: join(out, 'server'),
    });
    check(magic === 'RIFFWEBP', 'the bundled sharp encodes a WebP');
  } finally {
    launch('down');
  }
  check(await gone(up.pid, 15_000), `server PID ${String(up.pid)} is gone after down`);
  const leaks = findRepoPaths(out, REPO);
  check(
    leaks.length === 0,
    `no repo path in the bundle's text files${leaks.length > 0 ? `: ${leaks.join(', ')}` : ''}`,
  );
};

const { values } = parseArgs({
  options: { out: { type: 'string' }, port: { type: 'string' } },
  strict: true,
});
await runSmoke(
  'smoke-app',
  {
    port: values.port,
    defaultPort: 9391,
    dataDir: join(REPO, '.cache', 'tmp', 'build-app', 'data'),
  },
  (port, dataDir) => run(resolve(values.out ?? join(REPO, '.cache', 'app')), port, dataDir),
);
