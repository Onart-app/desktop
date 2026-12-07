import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeInstall, makeSandbox } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';
import { FAKE_COMFY_TAG } from './fake-archive.ts';
import { INSTALL_STEPS } from './types.ts';

import type { FakeMachine, FakeMachineOptions, Sandbox } from './fake-machine.ts';
import type { InstallOptions } from './types.ts';

const GIB = 1024 ** 3;

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

/** Everything {@link installEngine} needs for the sandbox; overrides win. */
const setup = (machineOptions: FakeMachineOptions = {}, overrides: Partial<InstallOptions> = {}) =>
  fakeInstall(box, machineOptions, overrides);

const keys = (machine: FakeMachine): string[] => machine.calls.map((call) => call.key);

const record = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(box.home, 'install.json'), 'utf8')) as Record<string, unknown>;

const failure = async (promise: Promise<unknown>): Promise<AppError> => {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

describe('installEngine: a fresh install', () => {
  it('runs the steps in order, each reported once, and writes install.json last', async () => {
    const { machine, events, options } = setup();
    const outcome = await installEngine(options);

    expect(keys(machine)).toEqual([
      'uv --version',
      'tar -x',
      'tar -x',
      'uv python install',
      'uv venv',
      'uv pip sync',
      'python -I',
    ]);
    expect(outcome.steps.map((step) => step.id)).toEqual([...INSTALL_STEPS]);
    // The resources carry the lock, so it is copied and nothing is compiled.
    expect(outcome.steps.filter((step) => step.state === 'skipped').map((s) => s.id)).toEqual([
      'lock',
    ]);
    const ended = events.filter((event) => event.state !== 'running').map((event) => event.step);
    expect(ended).toEqual([...INSTALL_STEPS]);
    expect(events.every((event) => event.total === INSTALL_STEPS.length)).toBe(true);
    expect(record()).toMatchObject({
      comfyui: { tag: FAKE_COMFY_TAG },
      uv: expect.stringContaining('0.11.23') as unknown,
      paths: { home: box.home, uvCacheDir: box.uvCache },
    });
    expect(existsSync(join(box.home, 'install.lock'))).toBe(false);
    expect(readdirSync(box.home).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('copies the tracked files from the resources, without tests and caches', async () => {
    const { options } = setup();
    await installEngine(options);
    const nodes = join(box.home, 'custom_nodes', 'onart_ops');
    expect(readdirSync(nodes).sort()).toEqual(['__init__.py', 'degrid.py']);
    expect(readFileSync(join(box.home, 'launch.py'), 'utf8')).toBe("print('launch')\n");
    const paths = readFileSync(join(box.home, 'extra_model_paths.yaml'), 'utf8');
    expect(paths).toContain(join(box.home, 'custom_nodes').replaceAll("'", "''"));
    expect(paths).not.toContain('ComfyUI-Shared');
  });

  it('keeps every child inside the home and sets UV_NO_PROGRESS', async () => {
    const { machine, options } = setup();
    await installEngine(options);
    const sync = machine.calls.find((call) => call.key === 'uv pip sync');
    expect(sync?.spec.env).toMatchObject({
      UV_NO_PROGRESS: '1',
      UV_CACHE_DIR: box.uvCache,
      UV_PYTHON_PREFERENCE: 'only-managed',
      TEMP: join(box.home, 'cache', 'tmp'),
      UV_LINK_MODE: 'hardlink',
    });
    expect(sync?.spec.env).not.toHaveProperty('VIRTUAL_ENV');
    expect(sync?.spec.cwd).toBe(box.home);
  });

  it('starts every uv with the one environment that keeps its folders under the root', async () => {
    const { machine, options } = setup();
    rmSync(join(box.resources, 'requirements.lock')); // the lock is compiled too, so every uv call of an install runs
    await installEngine(options);
    const uvCalls = machine.calls.filter((call) => call.key.startsWith('uv '));
    expect(new Set(uvCalls.map((call) => call.key))).toEqual(
      new Set(['uv --version', 'uv python install', 'uv venv', 'uv pip compile', 'uv pip sync']),
    );
    const home = box.home.toLowerCase();
    for (const call of uvCalls) {
      const env = call.spec.env;
      expect(env.UV_NO_CONFIG).toBe('1');
      for (const name of [
        'UV_PYTHON_INSTALL_DIR',
        'UV_TOOL_DIR',
        'UV_PYTHON_BIN_DIR',
        'APPDATA',
        'XDG_DATA_HOME',
        'XDG_CONFIG_HOME',
      ]) {
        expect(env[name]?.toLowerCase().startsWith(home), `${call.key}: ${name}`).toBe(true);
      }
    }
  });

  it('reports uv package lines as step progress', async () => {
    const { events, options } = setup();
    await installEngine(options);
    const lines = events.filter((event) => event.uv !== undefined);
    expect(lines.map((event) => [event.step, event.uv])).toEqual([
      ['packages', { phase: 'Resolved', count: 93 }],
      ['packages', { phase: 'Prepared', count: 93 }],
      ['packages', { phase: 'Installed', count: 93 }],
    ]);
  });

  it('reports the bytes of the whole run: done never falls, and the total stands once the packages announced their files', async () => {
    const { events, options } = setup();
    await installEngine(options);
    const seen = events.flatMap((event) =>
      event.bytes === undefined ? [] : [{ step: event.step, ...event.bytes }],
    );

    expect(seen.length).toBeGreaterThan(1);
    seen.slice(1).forEach((now, at) => {
      expect(now.done).toBeGreaterThanOrEqual(seen[at]?.done ?? 0);
    });
    // nothing is told before the packages announced their files, and the total is one figure from then on
    expect(seen[0]?.step).toBe('packages');
    expect(new Set(seen.map((one) => one.total)).size).toBe(1);
    expect(seen.at(-1)?.done).toBe(seen.at(-1)?.total);
    // while the big file is open it is named
    expect(seen.find((one) => one.open !== undefined)?.open).toMatchObject({ name: 'torch' });
  });

  it('compiles the lock only when none came with the resources', async () => {
    const { machine, options } = setup();
    rmSync(join(box.resources, 'requirements.lock'));
    await installEngine(options);
    expect(keys(machine)).toContain('uv pip compile');
    expect(keys(machine).indexOf('uv pip compile')).toBeLessThan(
      keys(machine).indexOf('uv pip sync'),
    );
  });
});

describe('installEngine: a re-run and a sync', () => {
  it('skips every finished step and leaves install.json alone', async () => {
    await installEngine(setup().options);
    const before = readFileSync(join(box.home, 'install.json'), 'utf8');

    const again = setup();
    const outcome = await installEngine(again.options);

    expect(keys(again.machine)).toEqual(['uv --version', 'python -I']);
    expect(Object.fromEntries(outcome.steps.map((step) => [step.id, step.state]))).toEqual({
      preflight: 'done',
      resources: 'skipped',
      checkout: 'skipped',
      python: 'skipped',
      venv: 'skipped',
      lock: 'skipped',
      packages: 'skipped',
      'model-paths': 'skipped',
      'node-list': 'skipped',
      torch: 'skipped',
      record: 'skipped',
    });
    expect(readFileSync(join(box.home, 'install.json'), 'utf8')).toBe(before);
  });

  it('removes install.json before the sync and writes it atomically after', async () => {
    await installEngine(setup().options);
    const oldSha = (record().lock as { sha256: string }).sha256;
    writeFileSync(join(box.resources, 'requirements.lock'), '# lock v2\ntorch==2.11.0\n');

    const seen: { atSync?: boolean; lockHeld?: boolean } = {};
    const again = setup({
      before: {
        'uv pip sync': () => {
          seen.atSync = existsSync(join(box.home, 'install.json'));
          seen.lockHeld = existsSync(join(box.home, 'install.lock'));
        },
      },
    });
    await installEngine(again.options);

    expect(seen).toEqual({ atSync: false, lockHeld: true });
    expect(keys(again.machine)).toContain('uv pip sync');
    expect(keys(again.machine)).not.toContain('uv python install');
    expect((record().lock as { sha256: string }).sha256).not.toBe(oldSha);
    expect(readdirSync(box.home).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('leaves no install.json when the sync fails', async () => {
    await installEngine(setup().options);
    writeFileSync(join(box.resources, 'requirements.lock'), '# lock v3\n');
    const failing = setup({ failing: { 'uv pip sync': 2 } });

    const error = await failure(installEngine(failing.options));

    expect(error.code).toBe('ENGINE_FAILED');
    expect(error.message).toContain('exit code 2');
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);
    expect(existsSync(join(box.home, 'install.lock'))).toBe(false);
    expect(failing.events.at(-1)).toMatchObject({ step: 'packages', state: 'failed' });
  });

  it('ends installed, noting it, when torch sees no device', async () => {
    const { events, options } = setup({ device: null });
    await installEngine(options);
    expect(record()).toMatchObject({ torch: { build: 'cu130', device: null } });
    const torch = events.filter((event) => event.step === 'torch');
    expect(torch.at(-1)).toMatchObject({ state: 'done' });
    expect(torch.map((event) => event.line ?? '').join(' | ')).toContain('sees no device');
  });

  it('works in place when the resources are the home', async () => {
    const home = join(box.repoDir, 'engines', 'comfy');
    const { events, options } = setup({}, { home, resources: home });
    await installEngine(options);
    expect(events.find((event) => event.step === 'resources')).toMatchObject({ state: 'skipped' });
    expect(existsSync(join(home, 'install.json'))).toBe(true);
  });
});

describe('installEngine: refused locations', () => {
  const refused = async (home: string, extra: Partial<InstallOptions> = {}): Promise<AppError> => {
    const { machine, options } = setup({}, { home, ...extra });
    const error = await failure(installEngine(options));
    expect(error.code).toBe('INVALID_INPUT');
    expect(machine.calls).toHaveLength(0);
    return error;
  };

  it('refuses a home on C: with the reason, before touching anything', async () => {
    const error = await refused('C:\\onart-test-engine');
    expect(error.message).toMatch(/on C:/);
    expect(existsSync('C:\\onart-test-engine')).toBe(false);
  });

  it("refuses a home inside Comfy Desktop's folders", async () => {
    const home = join(box.userHome, 'Documents', 'ComfyUI', 'engine');
    const error = await refused(home);
    expect(error.message).toMatch(/inside .*Documents.ComfyUI.*read-only/);
    expect(existsSync(home)).toBe(false);
  });

  it.each([
    'ComfyUI-Shared\\models\\engine',
    'ComfyUI-Installs\\engine',
    'Documents\\ComfyUI\\models',
  ])('refuses Comfy Desktop and the shared models: %s', async (inside) => {
    const error = await refused(join(box.userHome, inside));
    expect(error.message).toMatch(/inside .*read-only/);
  });

  it('refuses a home or a uv cache inside a model folder', async () => {
    const models = join(box.root, 'models');
    mkdirSync(models);
    const home = join(models, 'engine');
    expect((await refused(home, { protectedRoots: [models] })).message).toMatch(/engine home/);
    const cache = await refused(box.home, {
      protectedRoots: [models],
      uvCacheDir: join(models, 'uv'),
    });
    expect(cache.message).toMatch(/uv cache .* is inside/);
  });

  it('refuses a home that is a link into a protected folder', async () => {
    const models = join(box.root, 'models');
    mkdirSync(join(models, 'inner'), { recursive: true });
    const link = join(box.root, 'link');
    symlinkSync(join(models, 'inner'), link, 'junction');
    const error = await refused(link, { protectedRoots: [models] });
    expect(error.message).toMatch(/inside/);
  });

  it('refuses a relative or network path', async () => {
    expect((await refused('engines\\comfy')).message).toMatch(/local drive/);
  });
});

describe('installEngine: tools and space', () => {
  const refusedBefore = async (machineOptions: FakeMachineOptions): Promise<AppError> => {
    const { machine, options } = setup(machineOptions);
    const error = await failure(installEngine(options));
    expect(error.code).toBe('INVALID_INPUT');
    expect(keys(machine)).toEqual(['uv --version']);
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);
    return error;
  };

  it('names a missing uv', async () => {
    expect((await refusedBefore({ uvBanner: null })).message).toContain('uv is not on PATH');
  });

  it('refuses a uv below the minimum version', async () => {
    expect((await refusedBefore({ uvBanner: 'uv 0.9.4' })).message).toMatch(/uv 0\.11\.0 or newer/);
  });

  it('refuses a drive that is too full', async () => {
    const { machine, options } = setup({}, { freeSpace: () => 2 * GIB });
    const error = await failure(installEngine(options));
    expect(error.message).toMatch(/not enough space on [A-Z]:/);
    expect(keys(machine)).not.toContain('tar -x');
  });

  it('refuses a venv on another Python', async () => {
    mkdirSync(join(box.home, '.venv', 'Scripts'), { recursive: true });
    writeFileSync(join(box.home, '.venv', 'Scripts', 'python.exe'), 'fake');
    const { machine, options } = setup({ venvVersion: '3.11.9' });
    const error = await failure(installEngine(options));
    expect(error.message).toMatch(/has Python 3\.11\.9/);
    expect(keys(machine)).not.toContain('uv pip sync');
  });
});

describe('installEngine: a hand-copied home', () => {
  it('refuses a venv whose pyvenv.cfg points into the old home', async () => {
    await installEngine(setup().options);
    const moved = join(box.root, 'moved');
    cpSync(box.home, moved, { recursive: true });
    const again = setup({}, { home: moved });
    const error = await failure(installEngine(again.options));
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toMatch(/another engine folder/);
    expect(keys(again.machine)).not.toContain('uv pip sync');
  });
});

describe('installEngine: the install lock', () => {
  it('stops a second install while one holds the lock', async () => {
    mkdirSync(box.home, { recursive: true });
    const lock = join(box.home, 'install.lock');
    const held = JSON.stringify({ pid: 4242, startedAt: '2026-10-17T10:00:00.000Z', token: 'x' });
    writeFileSync(lock, held);
    const { machine, options } = setup({}, { processAlive: (pid) => pid === 4242 });

    const error = await failure(installEngine(options));

    expect(error.code).toBe('CONFLICT');
    expect(error.message).toContain('4242');
    expect(machine.calls).toHaveLength(0);
    expect(readFileSync(lock, 'utf8')).toBe(held);
  });

  it('takes over a lock whose process is gone', async () => {
    mkdirSync(box.home, { recursive: true });
    const lock = join(box.home, 'install.lock');
    writeFileSync(lock, JSON.stringify({ pid: 4242, startedAt: 'then', token: 'x' }));
    const { options } = setup({}, { processAlive: () => false });
    await installEngine(options);
    expect(existsSync(lock)).toBe(false);
  });

  it('stops a second install in the same process while the first runs', async () => {
    const release = new AbortController();
    const first = setup({ hangOn: 'uv python install' }, { signal: release.signal });
    const running = installEngine(first.options);
    const running2 = running.catch((error: unknown) => error);
    while (!keys(first.machine).includes('uv python install')) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }

    const second = setup({}, { processAlive: () => true });
    const error = await failure(installEngine(second.options));
    expect(error.code).toBe('CONFLICT');
    expect(second.machine.calls).toHaveLength(0);

    release.abort();
    expect(await running2).toMatchObject({ code: 'CANCELLED' });
    expect(existsSync(join(box.home, 'install.lock'))).toBe(false);
  });
});

describe('installEngine: cancelling', () => {
  it('stops the running command only, starts nothing after it and frees the lock', async () => {
    const controller = new AbortController();
    await installEngine(setup().options);
    writeFileSync(join(box.resources, 'requirements.lock'), '# lock v4\n');
    const { machine, options } = setup({ hangOn: 'uv pip sync' }, { signal: controller.signal });

    const running = installEngine(options);
    const caught = running.catch((error: unknown) => error);
    while (!keys(machine).includes('uv pip sync')) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    controller.abort();

    expect(await caught).toMatchObject({ code: 'CANCELLED' });
    expect(machine.stopped).toEqual(['uv pip sync']);
    expect(keys(machine).at(-1)).toBe('uv pip sync');
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);
    expect(existsSync(join(box.home, 'install.lock'))).toBe(false);
  });

  it('does not start when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const { machine, options } = setup({}, { signal: controller.signal });
    const error = await failure(installEngine(options));
    expect(error.code).toBe('CANCELLED');
    expect(machine.calls).toHaveLength(0);
  });
});

describe('installEngine: --dry-run', () => {
  it('runs only read-only probes and changes nothing', async () => {
    const { machine, events, options } = setup({}, { dryRun: true });
    const outcome = await installEngine(options);

    expect(outcome.dryRun).toBe(true);
    expect(keys(machine)).toEqual(['uv --version']);
    expect(existsSync(box.home)).toBe(false);
    const lines = events.flatMap((event) => (event.line === undefined ? [] : [event.line]));
    expect(lines.filter((line) => line.startsWith('would')).length).toBeGreaterThan(5);
    expect(lines.filter((line) => line.startsWith('would fetch'))).toHaveLength(2);
    expect(lines).toContain('would write it');
  });

  it('refuses while a live install holds the lock', async () => {
    mkdirSync(box.home, { recursive: true });
    writeFileSync(
      join(box.home, 'install.lock'),
      JSON.stringify({ pid: 4242, startedAt: 'now', token: 'x' }),
    );
    const { options } = setup({}, { dryRun: true, processAlive: () => true });
    expect((await failure(installEngine(options))).code).toBe('CONFLICT');
  });
});
