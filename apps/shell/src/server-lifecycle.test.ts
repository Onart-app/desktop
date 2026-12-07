import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ensureStudio, launcherArgs, serverConsoleLog } from './server-lifecycle.ts';
import { LAUNCH_TIMEOUT_MS } from './start-problem.ts';
import { words } from './speech.ts';
import { createStudioEndpoint } from './studio-endpoint.ts';
import {
  FAKE_BUILD_ID,
  failedStdout,
  fakeHealth,
  fakeLauncher,
  fakeLogs,
  healthOf,
} from './testing/fakes.ts';

const DATA_DIR = join('E:\\', 'scratch', 'data');
const CONFIG = { dataDir: DATA_DIR, port: 9301, explicitPort: true, buildId: FAKE_BUILD_ID };

/** The ports of one lifecycle: a down studio unless the test says otherwise. */
const world = () => {
  const launcher = fakeLauncher();
  const health = fakeHealth();
  const logs = fakeLogs();
  health.answer = undefined;
  let starting = 0;
  return {
    launcher,
    health,
    logs,
    ports: { launcher, health, logs },
    onStarting: () => {
      starting += 1;
    },
    starts: () => starting,
  };
};

describe('ensureStudio: a studio that already answers', () => {
  it('attaches without running the launcher or showing «starting»', async () => {
    const w = world();
    w.health.answer = healthOf();
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'ready',
      attached: true,
      port: 9301,
    });
    expect(w.launcher.runs).toEqual([]);
    expect(w.starts()).toBe(0);
  });

  it('asks the launcher about a studio that reports a data-folder key: another copy of Onart is a problem, the shell’s own studio is joined', async () => {
    const w = world();
    w.health.answer = { ...healthOf(), dataKey: 'a1b2c3d4e5f6' };
    w.launcher.answer = {
      exitCode: 1,
      stdout: failedStdout('CONFLICT', 'another copy', { reason: 'other-copy', port: 9301 }),
      stderr: '',
      timedOut: false,
    };
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'problem',
      problem: { kind: 'other-copy', port: 9301 },
    });
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['up']);

    const own = world();
    own.health.answer = { ...healthOf(), dataKey: 'a1b2c3d4e5f6' };
    expect(await ensureStudio(own.ports, CONFIG, own.onStarting)).toEqual({
      kind: 'ready',
      attached: true,
      port: 9301,
    });
    expect(own.starts()).toBe(0);
  });

  it('shows a mismatch for a server of another build and starts nothing', async () => {
    const w = world();
    w.health.answer = healthOf('0.0.0+older');
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'problem',
      problem: { kind: 'build-mismatch', server: '0.0.0+older', shell: FAKE_BUILD_ID },
    });
    expect(w.launcher.runs).toEqual([]);
  });

  it('shows a server older than 6.1b (no build in /health) as a mismatch, not as foreign', async () => {
    const w = world();
    w.health.answer = { ok: true, version: '0.0.0', pid: 4242 };
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'problem',
      problem: {
        kind: 'build-mismatch',
        server: words().noticePage.legacyBuild,
        shell: FAKE_BUILD_ID,
      },
    });
    expect(w.launcher.runs).toEqual([]);
  });
});

describe('ensureStudio: the repo’s dev studio', () => {
  const dev = { ...CONFIG, buildId: 'dev+abc123', acceptDevBuild: true };

  it('a dev shell attaches to a studio that reports the build `dev`', async () => {
    const w = world();
    w.health.answer = healthOf('dev');
    expect(await ensureStudio(w.ports, dev, w.onStarting)).toEqual({
      kind: 'ready',
      attached: true,
      port: 9301,
    });
    expect(w.launcher.runs).toEqual([]);
  });

  it('a dev shell accepts a `dev` studio it just started through the launcher', async () => {
    const w = world();
    w.launcher.onRun = () => {
      w.health.answer = healthOf('dev');
    };
    expect(await ensureStudio(w.ports, dev, w.onStarting)).toMatchObject({
      kind: 'ready',
      attached: false,
    });
  });

  it('a dev shell still refuses a studio of any other build', async () => {
    const w = world();
    w.health.answer = healthOf('0.0.0+older');
    expect(await ensureStudio(w.ports, dev, w.onStarting)).toEqual({
      kind: 'problem',
      problem: { kind: 'build-mismatch', server: '0.0.0+older', shell: 'dev+abc123' },
    });
  });

  it('a packaged shell (no dev flag) refuses a `dev` studio, found or just started', async () => {
    const found = world();
    found.health.answer = healthOf('dev');
    expect(await ensureStudio(found.ports, CONFIG, found.onStarting)).toEqual({
      kind: 'problem',
      problem: { kind: 'build-mismatch', server: 'dev', shell: FAKE_BUILD_ID },
    });
    const started = world();
    started.launcher.onRun = () => {
      started.health.answer = healthOf('dev');
    };
    expect(
      await ensureStudio(started.ports, { ...CONFIG, acceptDevBuild: false }, started.onStarting),
    ).toMatchObject({ kind: 'problem', problem: { kind: 'build-mismatch', server: 'dev' } });
  });
});

describe('ensureStudio: a studio that is down', () => {
  it('runs `up` with the shell’s data dir and port, within the backstop, and then attaches', async () => {
    const w = world();
    w.launcher.onRun = () => {
      w.health.answer = healthOf();
    };
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'ready',
      attached: false,
      port: 9301,
    });
    expect(w.starts()).toBe(1);
    expect(w.launcher.runs).toEqual([
      {
        command: 'up',
        args: ['--data-dir', DATA_DIR, '--port', '9301'],
        timeoutMs: LAUNCH_TIMEOUT_MS,
      },
    ]);
    expect(launcherArgs(CONFIG)).toEqual(w.launcher.runs[0]?.args);
  });

  it('leaves the port to the launcher when the shell was given none: the config’s port and network.lan decide', () => {
    const fromConfig = { dataDir: DATA_DIR, port: 9300, buildId: FAKE_BUILD_ID };
    expect(launcherArgs(fromConfig)).toEqual(['--data-dir', DATA_DIR]);
    expect(launcherArgs({ ...fromConfig, explicitPort: false })).toEqual(['--data-dir', DATA_DIR]);
    expect(launcherArgs({ ...fromConfig, explicitPort: true })).toEqual([
      '--data-dir',
      DATA_DIR,
      '--port',
      '9300',
    ]);
  });

  it('shows a mismatch when the launcher found a running server of another build', async () => {
    const w = world();
    w.launcher.onRun = () => {
      w.health.answer = healthOf('dev');
    };
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toMatchObject({
      kind: 'problem',
      problem: { kind: 'build-mismatch', server: 'dev', shell: FAKE_BUILD_ID },
    });
  });

  it('reports a launcher that says «running» while /health stays silent, with the log', async () => {
    const w = world();
    w.logs.text = 'listening on nothing';
    const start = await ensureStudio(w.ports, CONFIG, w.onStarting);
    expect(start).toMatchObject({
      kind: 'problem',
      problem: { kind: 'failed', logTail: 'listening on nothing' },
    });
    expect(w.logs.read).toEqual([serverConsoleLog(DATA_DIR)]);
  });
});

describe('ensureStudio: a port that changed', () => {
  const unpinned = { dataDir: DATA_DIR, port: 9300, buildId: FAKE_BUILD_ID };

  it('reads the config port again before it looks, and tells the endpoint', async () => {
    const w = world();
    const endpoint = createStudioEndpoint(9300);
    w.launcher.onRun = () => {
      w.health.answer = healthOf();
    };
    const start = await ensureStudio(
      w.ports,
      { ...unpinned, endpoint, readConfigPort: () => Promise.resolve(9350) },
      w.onStarting,
    );
    expect(start).toEqual({ kind: 'ready', attached: false, port: 9350 });
    expect(endpoint.port()).toBe(9350);
  });

  it('follows the port the launcher reports when an older server still runs on the old one', async () => {
    const w = world();
    const endpoint = createStudioEndpoint(9300);
    w.launcher.answer = {
      exitCode: 0,
      stdout: `${JSON.stringify({ state: 'running', pid: 4242, port: 9300 })}\n`,
      stderr: '',
      timedOut: false,
    };
    w.launcher.onRun = () => {
      w.health.answer = healthOf();
    };
    const start = await ensureStudio(
      w.ports,
      { ...unpinned, endpoint, readConfigPort: () => Promise.resolve(9350) },
      w.onStarting,
    );
    expect(start).toEqual({ kind: 'ready', attached: false, port: 9300 });
    expect(endpoint.port()).toBe(9300);
  });

  it('puts the endpoint back when the new port holds no studio of this build', async () => {
    const w = world();
    const endpoint = createStudioEndpoint(9300);
    w.health.answer = healthOf('0.0.0+other');
    const start = await ensureStudio(
      w.ports,
      { ...unpinned, endpoint, readConfigPort: () => Promise.resolve(9350) },
      w.onStarting,
    );
    expect(start).toMatchObject({ kind: 'problem', problem: { kind: 'build-mismatch' } });
    expect(endpoint.port()).toBe(9300);
  });

  it('puts the endpoint back when the start on the new port throws', async () => {
    const w = world();
    const endpoint = createStudioEndpoint(9300);
    w.launcher.rejects = true;
    await expect(
      ensureStudio(
        w.ports,
        { ...unpinned, endpoint, readConfigPort: () => Promise.resolve(9350) },
        w.onStarting,
      ),
    ).rejects.toThrow('launcher failed');
    expect(endpoint.port()).toBe(9300);
  });

  it('keeps an explicit --port whatever the config says', async () => {
    const w = world();
    w.launcher.onRun = () => {
      w.health.answer = healthOf();
    };
    const start = await ensureStudio(
      w.ports,
      { ...CONFIG, readConfigPort: () => Promise.resolve(9350) },
      w.onStarting,
    );
    expect(start).toMatchObject({ kind: 'ready', port: 9301 });
  });
});

describe('ensureStudio: why the launcher fails', () => {
  const failWith = (w: ReturnType<typeof world>, stdout: string, exitCode = 1) => {
    w.launcher.answer = { exitCode, stdout, stderr: '', timedOut: false };
  };

  it('a foreign process on the port: its exe and PID from the launcher’s answer, no log read', async () => {
    const w = world();
    failWith(
      w,
      failedStdout('CONFLICT', 'Port 9301 is held by …', {
        reason: 'port-held',
        port: 9301,
        pid: 900,
        exePath: 'C:\\Other\\app.exe',
      }),
    );
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'problem',
      problem: { kind: 'port-held', port: 9301, pid: 900, exePath: 'C:\\Other\\app.exe' },
    });
    expect(w.logs.read).toEqual([]);
  });

  it('a protected holder has a PID but no exe', async () => {
    const w = world();
    failWith(
      w,
      failedStdout('CONFLICT', 'held', { reason: 'port-held', port: 9301, pid: 4, exePath: null }),
    );
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toMatchObject({
      problem: { kind: 'port-held', pid: 4, exePath: undefined },
    });
  });

  it('a program that answers HTTP but is not Onart', async () => {
    const w = world();
    failWith(
      w,
      failedStdout('CONFLICT', 'answers', { reason: 'port-answers', port: 9301, status: 404 }),
    );
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'problem',
      problem: { kind: 'port-answers', port: 9301, status: 404 },
    });
  });

  it('a database written by a newer version, with the end of the log', async () => {
    const w = world();
    w.logs.text = 'Onart server: The database has migration 099-x';
    failWith(w, failedStdout('CONFLICT', 'newer', { reason: 'database-newer' }));
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'problem',
      problem: {
        kind: 'database-newer',
        logTail: 'Onart server: The database has migration 099-x',
      },
    });
  });

  it('the launcher’s own 60 s timeout, with the end of server-console.log', async () => {
    const w = world();
    w.logs.text = 'still loading';
    failWith(w, failedStdout('INTERNAL', 'did not answer', { reason: 'timeout' }));
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'problem',
      problem: { kind: 'timeout', seconds: 60, stopped: true, logTail: 'still loading' },
    });
    expect(w.logs.read).toEqual([join(DATA_DIR, 'logs', 'server-console.log')]);
  });

  it('another launcher is starting: busy, with nothing stopped', async () => {
    const w = world();
    w.logs.text = 'loading';
    failWith(w, failedStdout('INTERNAL', 'Another launcher', { reason: 'busy' }));
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'problem',
      problem: { kind: 'busy', logTail: 'loading' },
    });
  });

  it('the shell’s backstop outlasts the launcher’s lock wait plus its start wait', () => {
    expect(LAUNCH_TIMEOUT_MS).toBeGreaterThanOrEqual(2 * 60_000 + 10_000);
  });

  it('the shell’s backstop: a launcher that had to be ended', async () => {
    const w = world();
    w.logs.text = 'hung';
    w.launcher.answer = { exitCode: null, stdout: '', stderr: '', timedOut: true };
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'problem',
      problem: { kind: 'timeout', seconds: 130, stopped: false, logTail: 'hung' },
    });
  });

  it('an early exit of the server, or a launcher that prints nothing readable', async () => {
    const w = world();
    w.logs.text = 'crashed';
    failWith(
      w,
      failedStdout('INTERNAL', 'exited with code 1 while starting', { reason: 'exited' }),
    );
    expect(await ensureStudio(w.ports, CONFIG, w.onStarting)).toEqual({
      kind: 'problem',
      problem: { kind: 'failed', message: 'exited with code 1 while starting', logTail: 'crashed' },
    });

    const silent = world();
    silent.launcher.answer = {
      exitCode: null,
      stdout: '',
      stderr: 'spawn node.exe ENOENT',
      timedOut: false,
    };
    expect(await ensureStudio(silent.ports, CONFIG, silent.onStarting)).toMatchObject({
      problem: { kind: 'failed', message: 'spawn node.exe ENOENT' },
    });
  });

  it('shows «starting» before a launcher run that fails, too', async () => {
    const w = world();
    failWith(w, failedStdout('CONFLICT', 'held', { reason: 'port-held', pid: 1 }));
    await ensureStudio(w.ports, CONFIG, w.onStarting);
    expect(w.starts()).toBe(1);
  });
});
