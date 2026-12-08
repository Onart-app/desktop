import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeDirectActFiles } from '../../models/direct-act-files.ts';
import { makeFakeActFiles } from './fake-act-files.ts';
import { FAKE_COMFY, FAKE_PACK, FAKE_PACK_NAME, makeTarGz } from './fake-archive.ts';
import { fakeInstall, makeSandbox, writeFakeEngineHome } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';

import type { ChildProcess } from 'node:child_process';
import type { FakeMachineOptions, Sandbox } from './fake-machine.ts';
import type { InstallOptions } from './types.ts';

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

const setup = (machine: FakeMachineOptions = {}, overrides: Partial<InstallOptions> = {}) =>
  fakeInstall(box, machine, overrides);

/** An install whose file source reaches the network through `fetcher` (the chain's own downloader, no retry). */
const reaching = (fetcher: typeof fetch): Partial<InstallOptions> => ({
  files: makeDirectActFiles({ fetch: fetcher, maxAttempts: 1, retryBaseMs: 1 }),
});

/**
 * An install whose ComfyUI archive is `bytes`, delivered as if its pin named them: the chain's check passes, so what is proved is the
 * install's own check of every file against its list.
 */
const pinnedAs = (bytes: Buffer): Partial<InstallOptions> => {
  const rest = makeFakeActFiles();
  return {
    files: {
      fetch: async (request) => {
        const [file] = request.files;
        if (file?.url !== FAKE_COMFY.url) return rest.fetch(request);
        mkdirSync(request.folder, { recursive: true });
        const path = join(request.folder, file.name);
        writeFileSync(path, bytes);
        return [{ path, bytes: bytes.length, sha256: file.sha256 }];
      },
    },
  };
};

const failure = async (promise: Promise<unknown>): Promise<AppError> => {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

describe('the sources of an install come as archives, checked file by file', () => {
  it('unpacks ComfyUI and its pack with no git, and leaves no work folder behind', async () => {
    const { machine, options } = setup();
    await installEngine(options);

    const keys = machine.calls.map((call) => call.key);
    expect(keys.filter((key) => key.startsWith('git'))).toEqual([]);
    expect(keys.filter((key) => key === 'tar -x')).toHaveLength(2);
    expect(readFileSync(join(box.home, 'ComfyUI', 'main.py'), 'utf8')).toBe('# comfy\n');
    expect(readFileSync(join(box.home, 'custom_nodes', FAKE_PACK_NAME, 'LICENSE'), 'utf8')).toBe(
      'Apache-2.0\n',
    );
    expect(existsSync(join(box.home, 'cache', 'tmp', 'unpack', 'ComfyUI'))).toBe(false);
    expect(JSON.parse(readFileSync(join(box.home, 'install.json'), 'utf8'))).toMatchObject({
      source: 'archive',
      comfyui: { commit: FAKE_COMFY.commit },
      packs: [{ name: FAKE_PACK_NAME, commit: FAKE_PACK.commit }],
    });
  });

  it('refuses an archive that is not the pinned one before anything is unpacked', async () => {
    const repacked = makeTarGz([
      { path: 'other-top/', type: '5' },
      ...Object.entries(FAKE_COMFY.files).map(([path, data]) => ({
        path: `other-top/${path}`,
        data,
      })),
    ]);
    const files = makeFakeActFiles({
      bytesOf: (file) => (file.url === FAKE_COMFY.url ? repacked : undefined),
    });
    const { machine, options } = setup({}, { files });

    expect(await failure(installEngine(options))).toMatchObject({
      code: 'ENGINE_SUPPLY',
      details: { why: 'supply', supply: 'hash' },
    });
    expect(existsSync(join(box.home, 'ComfyUI'))).toBe(false);
    expect(machine.calls.map((call) => call.key)).not.toContain('tar -x');
  });

  it('refuses when one file differs, and switches nothing', async () => {
    const changed = makeTarGz([
      { path: 'top/main.py', data: '# changed\n' },
      { path: 'top/requirements.txt', data: FAKE_COMFY.files['requirements.txt'] ?? '' },
      { path: 'top/comfy/model.py', data: FAKE_COMFY.files['comfy/model.py'] ?? '' },
    ]);
    const { machine, options } = setup({}, pinnedAs(changed));

    const error = await failure(installEngine(options));

    expect(error).toMatchObject({
      code: 'ENGINE_SUPPLY',
      details: { why: 'supply', supply: 'hash' },
    });
    expect(existsSync(join(box.home, 'ComfyUI'))).toBe(false);
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);
    expect(existsSync(join(box.home, 'cache', 'tmp', 'unpack', 'ComfyUI'))).toBe(false);
    expect(machine.calls.map((call) => call.key)).not.toContain('uv venv');
  });

  it('refuses an extra file the list does not name', async () => {
    const extra = makeTarGz([
      ...Object.entries(FAKE_COMFY.files).map(([path, data]) => ({ path: `top/${path}`, data })),
      { path: 'top/planted.py', data: 'import os\n' },
    ]);
    const { options } = setup({}, pinnedAs(extra));

    expect(await failure(installEngine(options))).toMatchObject({
      code: 'ENGINE_SUPPLY',
      details: { supply: 'hash' },
    });
    expect(existsSync(join(box.home, 'ComfyUI'))).toBe(false);
  });

  it('refuses an archive entry that leaves its folder or is a link, before anything is unpacked', async () => {
    for (const entry of [
      { path: 'top/../../escape.py', data: 'x' },
      { path: 'top/link', type: '2' as const },
      { path: 'top/C:/escape.py', data: 'x' },
      { path: 'top/main.py:stream', data: 'x' },
    ]) {
      const { machine, options } = setup({}, pinnedAs(makeTarGz([entry])));
      expect(await failure(installEngine(options))).toMatchObject({
        code: 'ENGINE_SUPPLY',
        details: { supply: 'unpack' },
      });
      expect(machine.calls.map((call) => call.key)).not.toContain('tar -x');
    }
    expect(existsSync(join(box.root, 'escape.py'))).toBe(false);
  });

  it('reads an unreachable server as supply, and a refusing one too', async () => {
    const offline = setup(
      {},
      reaching(() => Promise.reject(new TypeError('fetch failed'))),
    );
    expect(await failure(installEngine(offline.options))).toMatchObject({
      code: 'ENGINE_SUPPLY',
      details: { why: 'supply', supply: 'offline' },
    });
    const refused = setup(
      {},
      reaching(() => Promise.resolve(new Response('no', { status: 404 }))),
    );
    expect(await failure(installEngine(refused.options))).toMatchObject({
      details: { supply: 'refused' },
    });
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);
  });
});

describe('an existing tree is read, never unpacked over', () => {
  it('refuses a ComfyUI folder that is not the pinned one and leaves it as it was', async () => {
    mkdirSync(join(box.home, 'ComfyUI'), { recursive: true });
    writeFileSync(join(box.home, 'ComfyUI', 'main.py'), '# somebody else\n');
    const { machine, options } = setup();

    const error = await failure(installEngine(options));

    expect(error.details).toMatchObject({ why: 'foreign-folder' });
    expect(readFileSync(join(box.home, 'ComfyUI', 'main.py'), 'utf8')).toBe('# somebody else\n');
    expect(machine.calls.map((call) => call.key)).not.toContain('tar -x');
  });

  it('accepts a tree whose files are exactly the list when no record names it (a cut-off run)', async () => {
    const first = setup({ failing: { 'uv venv': 1 } });
    await failure(installEngine(first.options));
    expect(existsSync(join(box.home, 'ComfyUI', 'main.py'))).toBe(true);

    const again = setup();
    await installEngine(again.options);

    expect(again.machine.calls.map((call) => call.key)).not.toContain('tar -x');
    expect(existsSync(join(box.home, 'install.json'))).toBe(true);
  });

  it("accepts a cut-off run's tree that Python's bytecode cache wrote into (the node list ran ComfyUI)", async () => {
    await failure(installEngine(setup({ failing: { 'uv venv': 1 } }).options));
    const caches = [
      join(box.home, 'ComfyUI', '__pycache__'),
      join(box.home, 'custom_nodes', FAKE_PACK_NAME, '__pycache__'),
    ];
    for (const cache of caches) {
      mkdirSync(cache, { recursive: true });
      writeFileSync(join(cache, 'main.cpython-312.pyc'), 'bytecode');
    }

    const again = setup();
    await installEngine(again.options);

    expect(again.machine.calls.map((call) => call.key)).not.toContain('tar -x');
    expect(existsSync(join(box.home, 'install.json'))).toBe(true);
  });

  it('reads a home the record names at the pinned commit as in place, whatever put it there', async () => {
    await writeFakeEngineHome(box.home);
    mkdirSync(join(box.home, 'ComfyUI', '.git'), { recursive: true });
    writeFileSync(join(box.home, 'ComfyUI', '.git', 'HEAD'), FAKE_COMFY.commit);
    mkdirSync(join(box.home, 'custom_nodes', FAKE_PACK_NAME), { recursive: true });
    const { machine, options } = setup();

    await installEngine(options);

    expect(machine.calls.map((call) => call.key)).not.toContain('tar -x');
    expect(readdirSync(join(box.home, 'ComfyUI')).sort()).toEqual(['.git', 'main.py']);
  });
});

describe('a home behind on its pack only', () => {
  it('fetches the pack and leaves ComfyUI alone', async () => {
    await installEngine(setup().options);
    const record = JSON.parse(readFileSync(join(box.home, 'install.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    writeFileSync(join(box.home, 'install.json'), JSON.stringify({ ...record, packs: [] }));
    rmSync(join(box.home, 'custom_nodes', FAKE_PACK_NAME), { recursive: true });
    const again = setup();

    await installEngine(again.options);

    expect(again.machine.calls.filter((call) => call.key === 'tar -x')).toHaveLength(1);
    expect(existsSync(join(box.home, 'custom_nodes', FAKE_PACK_NAME, 'LICENSE'))).toBe(true);
  });
});

describe('a clean Windows: no git and no uv on PATH', () => {
  it('installs with the uv the app ships, from the archives, in the packaged layout', async () => {
    const uvExe = join(box.root, 'resources', 'uv', 'uv.exe');
    const { machine, options } = setup({ onPath: false }, { uvExe });

    await installEngine(options);

    const calls = machine.calls;
    expect(calls.every((call) => call.spec.command !== 'git' && call.spec.command !== 'uv')).toBe(
      true,
    );
    expect(calls.filter((call) => call.spec.command === uvExe).length).toBeGreaterThan(2);
    expect(existsSync(join(box.home, 'install.json'))).toBe(true);
  });

  it('reads a uv that cannot start as a missing tool, not as a failed install', async () => {
    const { options } = setup({ onPath: false });

    const error = await failure(installEngine(options));

    expect(error.code).toBe('INVALID_INPUT');
    expect(error.details).toEqual({ problems: [{ kind: 'tool-missing', tool: 'uv' }] });
  });
});

describe('a cancel while an archive is being unpacked', () => {
  it('stops the unpack, leaves no ComfyUI folder and no record, and a second run finishes', async () => {
    const controller = new AbortController();
    const first = setup({ hangOn: 'tar -x' }, { signal: controller.signal });
    const running = failure(installEngine(first.options));
    await first.machine.hanging;
    controller.abort();

    expect(await running).toMatchObject({ code: 'CANCELLED' });
    expect(first.machine.stopped).toEqual(['tar -x']);
    expect(existsSync(join(box.home, 'ComfyUI'))).toBe(false);
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);

    await installEngine(setup().options);
    expect(existsSync(join(box.home, 'ComfyUI', 'main.py'))).toBe(true);
  });
});

describe('a failed unpack while tar.exe still holds the work folder', () => {
  /** Starts an install whose `tar -x` finds a process standing in the unpack folder, as tar.exe does (Windows keeps such a folder). */
  const holdingInstall = (after: () => void, signal?: AbortSignal) => {
    const holders: ChildProcess[] = [];
    const tree = join(box.home, 'cache', 'tmp', 'unpack', 'ComfyUI', 'tree');
    const run = setup(
      {
        before: {
          'tar -x': async () => {
            const holder = spawn(
              process.execPath,
              ['-e', 'console.log("up"); setTimeout(() => {}, 60000)'],
              { cwd: tree, stdio: ['ignore', 'pipe', 'ignore'] },
            );
            holders.push(holder);
            await once(holder.stdout, 'data'); // it stands in the folder from here on
            after();
          },
        },
      },
      signal === undefined ? {} : { signal },
    );
    return {
      options: run.options,
      release: async (): Promise<void> => {
        for (const holder of holders) {
          holder.kill();
          await once(holder, 'exit');
        }
      },
    };
  };

  it('ends with the error of the unpack, not with the failure to remove the folder', async () => {
    const run = holdingInstall(() => {
      throw new AppError('ENGINE_FAILED', 'tar failed');
    });
    try {
      expect(await failure(installEngine(run.options))).toMatchObject({
        code: 'ENGINE_FAILED',
        message: 'tar failed',
      });
    } finally {
      await run.release();
    }
  });

  it('ends with the cancel when the install was cancelled', async () => {
    const controller = new AbortController();
    const run = holdingInstall(() => {
      controller.abort();
      throw new AppError('CANCELLED', 'tar was stopped');
    }, controller.signal);
    try {
      expect(await failure(installEngine(run.options))).toMatchObject({
        code: 'CANCELLED',
        message: 'tar was stopped',
      });
    } finally {
      await run.release();
    }
  });
});

describe('a pinned pack the engine lacks is added in place', () => {
  const packFolder = (): string => join(box.home, 'custom_nodes', FAKE_PACK_NAME);
  const recordFile = (): string => join(box.home, 'install.json');

  /** An installed engine whose record never named the pack; the folder is gone too unless `keepFolder`. */
  const installedWithoutPack = async (keepFolder = false): Promise<void> => {
    await installEngine(setup().options);
    const record = JSON.parse(readFileSync(recordFile(), 'utf8')) as Record<string, unknown>;
    writeFileSync(recordFile(), JSON.stringify({ ...record, packs: [] }));
    if (!keepFolder) rmSync(packFolder(), { recursive: true });
  };

  it('leaves the home exactly as it was when the pack cannot be fetched', async () => {
    await installedWithoutPack();
    const before = readFileSync(recordFile(), 'utf8');
    const { machine, options } = setup(
      {},
      reaching(() => Promise.reject(new TypeError('fetch failed'))),
    );

    expect(await failure(installEngine(options))).toMatchObject({
      details: { supply: 'offline' },
    });

    expect(readFileSync(recordFile(), 'utf8')).toBe(before);
    expect(existsSync(packFolder())).toBe(false);
    expect(machine.calls.map((call) => call.key)).not.toContain('uv pip sync');
  });

  it('fetches only the pack, makes no packages sync, and names the pack in the record at the end', async () => {
    await installedWithoutPack();
    const { machine, options } = setup();

    await installEngine(options);

    expect(machine.calls.map((call) => call.key).filter((key) => key === 'tar -x')).toHaveLength(1);
    expect(machine.calls.map((call) => call.key)).not.toContain('uv pip sync');
    expect(existsSync(join(packFolder(), 'LICENSE'))).toBe(true);
    expect(JSON.parse(readFileSync(recordFile(), 'utf8'))).toMatchObject({
      packs: [{ name: FAKE_PACK_NAME, commit: FAKE_PACK.commit }],
      torch: { build: 'cu130' },
    });
  });

  it('heals a run that stopped between the rename and the record: the folder found equal is adopted, nothing fetched', async () => {
    await installedWithoutPack(true);
    const { machine, options } = setup();

    await installEngine(options);

    expect(machine.calls.map((call) => call.key)).not.toContain('tar -x');
    expect(JSON.parse(readFileSync(recordFile(), 'utf8'))).toMatchObject({
      packs: [{ name: FAKE_PACK_NAME, commit: FAKE_PACK.commit }],
    });
  });
});
