import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

import { ENGINE_PORT_SPAN } from '@onart/core';
import { claimTestPort, claimTestPorts } from '@onart/test-kit';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  ENGINE_SECRET_ENV,
  ENGINE_SECRET_HEADER,
  engineAuthHeaders,
} from '../comfy/engine-secret.ts';
import { makeComfySupervisor } from './comfy-supervisor.ts';
import { readEngineInstall } from './engine-install.ts';
import { makeEngineLauncher } from './engine-launcher.ts';
import { makeSystemStatsProbe } from './system-stats-probe.ts';
import { makeWindowsProcessInfo } from './windows-processes.ts';

import type { EngineInstall } from './engine-install.ts';
import type { EngineStatus } from '@onart/contracts';

/** How many ports the supervisor walks from its first one (core's engine port span). */
const WALK_SPAN = ENGINE_PORT_SPAN;
/** How many heads of a walk are tried before the claim gives up. */
const CLAIM_ATTEMPTS = 20;

/**
 * The tests start real engines on ports they claim, never the studio's (9241…9249 by default) or the Figma plugin
 * range, so the tests stay green while the user's studio and engine run. The claim is `WALK_SPAN` contiguous ports:
 * one free port from the test range, then the eight above it (a range of exactly eight, so all of them or none).
 * The supervisor takes over a stale engine of ours on its port.
 */
const claimWalk = async (): Promise<{ first: number; release: () => void }> => {
  for (let attempt = 0; attempt < CLAIM_ATTEMPTS; attempt += 1) {
    const head = await claimTestPort();
    try {
      const rest = await claimTestPorts(WALK_SPAN - 1, {
        first: head.port + 1,
        last: head.port + WALK_SPAN - 1,
      });
      return {
        first: head.port,
        release: () => {
          rest.release();
          head.release();
        },
      };
    } catch {
      // one of the eight above is claimed or held: give the head back and try another
      head.release();
    }
  }
  throw new Error(
    `no ${String(WALK_SPAN)} contiguous free ports after ${String(CLAIM_ATTEMPTS)} tries`,
  );
};

/** The first port of the claimed walk, set for the engine tests below. */
let walk: { first: number; release: () => void } | undefined;
const firstPort = (): number => walk?.first ?? 0;

const HOME = resolve(import.meta.dirname, '../../../../engines/comfy');
const installed = process.platform === 'win32' && existsSync(join(HOME, 'install.json'));

/**
 * A stand-in for ComfyUI's main.py: serves /system_stats on --port, nothing else, and only to a request that carries the
 * secret the launcher put in its environment (the pack's guard.py does that in the real engine).
 */
const FAKE_MAIN = `import http.server, json, os, sys
port = int(sys.argv[sys.argv.index("--port") + 1])
secret = os.environ["${ENGINE_SECRET_ENV}"]
class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get("${ENGINE_SECRET_HEADER}") != secret:
            self.send_response(401)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if self.path != "/system_stats":
            self.send_response(404)
            self.end_headers()
            return
        body = json.dumps({"system": {"comfyui_version": "0.0.0-fake"}, "devices": []}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *args):
        pass
print("fake ComfyUI on", port, file=sys.stderr, flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
`;

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })),
  );
});

/** The real install with a fake ComfyUI checkout and model-paths file in a temp dir on E:. */
const fakeEngine = async (): Promise<{ install: EngineInstall; dataDir: string }> => {
  const root = await mkdtemp(join(tmpdir(), 'engine-'));
  roots.push(root);
  const comfyDir = join(root, 'ComfyUI');
  await mkdir(comfyDir);
  await writeFile(join(comfyDir, 'main.py'), FAKE_MAIN);
  await writeFile(join(comfyDir, 'comfyui_version.py'), '__version__ = "0.0.0-fake"\n');
  const modelPaths = join(root, 'extra_model_paths.yaml');
  await writeFile(modelPaths, '# none\n');
  const install = { ...(await readEngineInstall(HOME)), comfyDir, modelPaths };
  return { install, dataDir: join(root, 'data') };
};

/** The process table and identity a launcher needs to reap its own tree on a timeout. */
const ownership = (install: EngineInstall, dataDir: string) => ({
  info: makeWindowsProcessInfo(),
  identity: { home: install.home, dataDir },
});

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const waitGone = async (pids: number[], ms: number): Promise<boolean> => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (pids.every((pid) => !alive(pid))) {
      return true;
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  return false;
};

describe.skipIf(!installed)('the engine with the real venv python and launch.py', () => {
  beforeAll(async () => {
    walk = await claimWalk();
  });
  afterAll(() => {
    walk?.release();
    walk = undefined;
  });

  it('reports the refusal of launch.py (exit 2) before the launch line', async () => {
    const { install, dataDir } = await fakeEngine();
    const missing = { ...install, modelPaths: join(dataDir, 'no-such.yaml') };
    const launcher = makeEngineLauncher({
      install: missing,
      dataDir,
      logFile: join(dataDir, 'engine.log'),
      ...ownership(install, dataDir),
    });

    const result = await launcher.start(firstPort());

    expect(result).toMatchObject({ kind: 'exited', code: 2 });
    expect(result.kind === 'exited' ? result.reason : '').toMatch(/no-such\.yaml not found/);
  });

  it('stops a stale engine of ours on the port and takes the port over', async () => {
    const { install, dataDir } = await fakeEngine();
    const logFile = join(dataDir, 'stale.log');
    const stale = await makeEngineLauncher({
      install,
      dataDir,
      logFile,
      ...ownership(install, dataDir),
    }).start(firstPort());
    if (stale.kind !== 'launched') {
      throw new Error(`the stale engine did not start: ${stale.reason}`);
    }
    const probe = makeSystemStatsProbe();
    while (!(await probe.ready(firstPort()))) {
      await new Promise((done) => setTimeout(done, 100));
    }
    const supervisor = makeComfySupervisor({
      install,
      dataDir,
      firstPort: firstPort(),
      onState: () => undefined,
      timings: { readyTimeoutMs: 30_000, pollMs: 100 },
    });

    const { port } = await supervisor.ensureRunning();
    const staleCode = await stale.handle.exited;
    await supervisor.stop();

    expect(port).toBe(firstPort());
    expect(staleCode).not.toBe(15); // killed by the verified Stop-Process, not by its stdin
    // `exited` is the venv redirector's exit; the interpreter it started (`launch.pid`) may still be
    // terminating under load
    expect(await waitGone([stale.handle.launch.pid], 5_000)).toBe(true);
  }, 60_000);

  it('starts, records both PIDs, answers, and stops on stdin close with exit 15', async () => {
    const { install, dataDir } = await fakeEngine();
    const states: EngineStatus[] = [];
    const supervisor = makeComfySupervisor({
      install,
      dataDir,
      firstPort: firstPort(),
      onState: (status) => states.push(status),
      timings: { readyTimeoutMs: 30_000, pollMs: 100 },
    });

    const { port } = await supervisor.ensureRunning();
    const record = JSON.parse(await readFile(join(dataDir, 'run', 'engine.json'), 'utf8')) as {
      launcher: { pid: number; exePath: string; commandLine: string };
      interpreter: { pid: number; exePath: string; parentPid: number; commandLine: string };
    };
    const url = `http://127.0.0.1:${String(port)}/system_stats`;
    const stats = await fetch(url, { headers: engineAuthHeaders(port) });
    const bare = await fetch(url);
    await supervisor.stop();

    expect(port).toBeGreaterThanOrEqual(firstPort());
    expect(port).toBeLessThanOrEqual(firstPort() + WALK_SPAN - 1);
    expect(stats.status).toBe(200);
    expect(bare.status).toBe(401); // the engine started with the secret the launcher made, and asks for it
    expect(record.launcher.exePath.toLowerCase()).toBe(install.python.toLowerCase());
    expect(record.interpreter.parentPid).toBe(record.launcher.pid);
    expect(record.interpreter.pid).not.toBe(record.launcher.pid);
    for (const facts of [record.launcher, record.interpreter]) {
      expect(facts.commandLine).toContain('launch.py');
      expect(facts.commandLine).toContain(dataDir);
    }
    expect(states.map((status) => status.state)).toEqual([
      'starting',
      'ready',
      'stopping',
      'stopped',
    ]);
    expect(states.at(-1)?.message).toBeUndefined(); // exit 15, no kill
    expect(await waitGone([record.launcher.pid, record.interpreter.pid], 5000)).toBe(true);
    expect(await readFile(join(dataDir, 'run', 'engine.json'), 'utf8')).toBe('null\n');
    expect(await readFile(join(dataDir, 'logs', 'engine.log'), 'utf8')).toMatch(/fake ComfyUI on/);
  }, 60_000);

  it('leaves no engine behind when the server process is killed (the watchdog)', async () => {
    const { install, dataDir } = await fakeEngine();
    const launcherUrl = pathToFileURL(join(import.meta.dirname, 'engine-launcher.ts')).href;
    const processesUrl = pathToFileURL(join(import.meta.dirname, 'windows-processes.ts')).href;
    const options = {
      install,
      dataDir,
      logFile: join(dataDir, 'engine.log'),
      identity: { home: install.home, dataDir },
    };
    const script = `const { makeEngineLauncher } = await import(${JSON.stringify(launcherUrl)});
const { makeWindowsProcessInfo } = await import(${JSON.stringify(processesUrl)});
const options = { ...${JSON.stringify(options)}, info: makeWindowsProcessInfo() };
const result = await makeEngineLauncher(options).start(${String(firstPort())});
console.log(JSON.stringify(result.kind === 'launched' ? { launcher: result.handle.launcherPid, ...result.handle.launch } : result));
setInterval(() => {}, 1000);`;
    const server = spawn(process.execPath, ['--input-type=module', '-e', script], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const line = await new Promise<string>((done) => {
      createInterface({ input: server.stdout }).once('line', done);
    });
    const launched = JSON.parse(line) as { launcher?: number; pid?: number };
    expect(launched.pid).toBeTypeOf('number');
    const pids = [launched.launcher ?? 0, launched.pid ?? 0];
    expect(pids.every(alive)).toBe(true);

    server.kill(); // TerminateProcess: the "server" dies without closing anything itself

    expect(await waitGone(pids, 10_000)).toBe(true);
    expect(await makeWindowsProcessInfo().describe(launched.pid ?? 0)).toBeUndefined();
  }, 60_000);
});
