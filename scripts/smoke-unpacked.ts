/**
 * One smoke run of the packaged app, outside the gate; the release workflow runs it on the packaged app before it publishes. On the repo's Node 26, after `node scripts/build-installer.ts`:
 *
 *   node scripts/smoke-unpacked.ts [--unpacked <dir>] [--port 9393]
 *
 * Starts the unpacked app (`<installer out>\dist\win-unpacked\Onart.exe`, default `.cache\installer`) with a data folder of its own
 * (`.cache\tmp\smoke-unpacked\data`, made and deleted here, its `config.json` moving the engine port off the studio's) and a port of
 * its own, then checks that `/health` answers with the build id the bundle's marker holds (the build that was made, not any build), the
 * bundled SPA is served, the shell logged its start, and the packaged CLI (`resourcesservercli.mjs` on the bundled node, not the
 * repo's) answers `status`, prints its skill and lists models with no test model among them (the no-GPU stub), and that the bundled
 * `uv.exe` runs and is the pinned version. It stops what it started: the app's own process tree, then the server through the
 * bundled launcher's `down`. Nothing loads on the GPU. Never touches the studio on 9240, its data, or a process it did not start. The
 * app opens a window and a tray icon for the time it runs. Exit codes: 0 passed, 1 failed, 10 not Node 26.
 */
import './node-guard.ts';

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { PRODUCT_NAME } from '../packages/contracts/src/product.ts';
import { UV_PIN } from '../packages/infra/src/engine/install/pins.ts';

import { check, runSmoke, until } from './harness/smoke.ts';

import type { ChildProcess } from 'node:child_process';

const REPO = resolve(import.meta.dirname, '..');
const POLL_MS = 1000;
const START_WITHIN_MS = 120_000;
const STOP_WITHIN_MS = 20_000;

/** The server's `/health` answer on `port`, or undefined. */
const health = async (port: number): Promise<{ ok: boolean; build?: string } | undefined> => {
  try {
    const response = await fetch(`http://127.0.0.1:${String(port)}/health`, {
      signal: AbortSignal.timeout(1500),
    });
    return response.ok ? ((await response.json()) as { ok: boolean; build?: string }) : undefined;
  } catch {
    return undefined;
  }
};

/** The packaged CLI's files, in the unpacked app. */
const packagedFiles = (unpacked: string) => {
  const resources = join(unpacked, 'resources');
  return {
    node: join(resources, 'node', 'node.exe'),
    server: join(resources, 'server'),
    cli: join(resources, 'server', 'cli.mjs'),
    marker: join(resources, 'server', 'runtime-layout.json'),
    uv: join(resources, 'uv', 'uv.exe'),
  };
};

/** What the packaged CLI prints for `args` against the studio on `port`: the bundled node runs the bundled `cli.mjs`; a failing exit throws with what it printed. */
const packagedCli = (files: ReturnType<typeof packagedFiles>, port: number, ...args: string[]) => {
  const result = spawnSync(files.node, [files.cli, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ONART_URL: `http://127.0.0.1:${String(port)}` },
  });
  if (result.status !== 0) {
    throw new Error(
      `onart ${args.join(' ')} exited ${String(result.status)}: ${result.stdout}${result.stderr}`,
    );
  }
  return result.stdout;
};

/**
 * Ends the app this script started, with the windows and helpers it made, only while its handle
 * says it still runs: after its exit the pid may belong to a stranger.
 */
const stopApp = (app: ChildProcess): void => {
  if (app.pid === undefined || app.exitCode !== null || app.signalCode !== null) return;
  try {
    execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    // The app exited between the check and the kill: nothing is left to stop.
  }
};

const run = async (unpacked: string, port: number, dataDir: string): Promise<void> => {
  const exe = join(unpacked, `${PRODUCT_NAME}.exe`);
  const files = packagedFiles(unpacked);
  const { node } = files;
  const launcher = join(files.server, 'launcher.mjs');
  for (const file of [exe, node, launcher, files.cli, files.marker, files.uv]) {
    if (!existsSync(file)) throw new Error(`${file} is missing: build the installer first`);
  }
  check((await health(port)) === undefined, `port ${String(port)} is free`);
  const app = spawn(exe, ['--data-dir', dataDir, '--port', String(port)], { stdio: 'ignore' });
  const pid = app.pid;
  if (pid === undefined) throw new Error('the app did not start');
  console.log(`started ${exe} (PID ${String(pid)}) on port ${String(port)}`);
  try {
    const up = await until(
      async () => (await health(port)) !== undefined,
      START_WITHIN_MS,
      POLL_MS,
    );
    check(up, '/health answers');
    const answer = await health(port);
    const built = (JSON.parse(readFileSync(files.marker, 'utf8')) as { build: string }).build;
    check(
      answer?.ok === true && answer.build === built,
      `/health reports build ${answer?.build ?? ''}, the bundle was built as ${built}`,
    );
    const spa = await fetch(`http://127.0.0.1:${String(port)}/app/`);
    check(spa.status === 200, `/app/ serves the bundled SPA (${String(spa.status)})`);
    const shellLog = join(dataDir, 'shell', 'logs', 'main.log');
    check(
      existsSync(shellLog) && readFileSync(shellLog, 'utf8').includes('"msg":"start"'),
      'the shell logged its start in the data folder of its own',
    );
    const status = packagedCli(files, port, 'status');
    check(status.trim().startsWith('{'), 'the packaged CLI answers status');
    const skill = packagedCli(files, port, 'skill');
    check(skill.includes('onart'), 'the packaged CLI prints its skill');
    const models = (
      JSON.parse(packagedCli(files, port, 'models')) as { models: { id: string }[] }
    ).models.map((model) => model.id);
    check(
      models.length > 0,
      `the app lists its models through the packaged CLI (${models.join(', ')})`,
    );
    check(!models.includes('stub'), 'no test model in the list');
    const uv = execFileSync(files.uv, ['--version'], { encoding: 'utf8' }).trim();
    check(uv.startsWith(`uv ${UV_PIN.version}`), `the bundled uv runs (${uv})`);
  } finally {
    stopApp(app);
    try {
      execFileSync(node, [launcher, 'down', '--port', String(port), '--data-dir', dataDir], {
        stdio: 'ignore',
      });
    } catch {
      // Nothing answered to stop; the check after this block says whether the port is free.
    }
  }
  check(
    await until(async () => (await health(port)) === undefined, STOP_WITHIN_MS, POLL_MS),
    'the server is down',
  );
};

const { values } = parseArgs({
  options: { unpacked: { type: 'string' }, port: { type: 'string' } },
  strict: true,
});
await runSmoke(
  'smoke-unpacked',
  {
    port: values.port,
    defaultPort: 9393,
    dataDir: join(REPO, '.cache', 'tmp', 'smoke-unpacked', 'data'),
  },
  (port, dataDir) =>
    run(
      resolve(values.unpacked ?? join(REPO, '.cache', 'installer', 'dist', 'win-unpacked')),
      port,
      dataDir,
    ),
);
