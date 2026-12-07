import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { readEngineInstall } from './engine-install.ts';
import { parseLaunchLine } from './engine-launcher.ts';
import { makeEngineRecordFile } from './engine-record-file.ts';

const facts = (pid: number) => ({
  pid,
  parentPid: 1,
  exePath: 'E:\\x\\python.exe',
  commandLine: null,
  startedAt: '2026-10-16T01:32:04.338Z',
});

describe('parseLaunchLine', () => {
  it('reads launch.py’s JSON line and ignores everything else', () => {
    const line =
      '{"event": "launch", "pid": 12, "ppid": 11, "port": 9241, "comfyui": "0.40.0", "python": "3.12.13"}';
    expect(parseLaunchLine(line)).toEqual({
      pid: 12,
      ppid: 11,
      port: 9241,
      comfyui: '0.40.0',
      python: '3.12.13',
    });
    expect(parseLaunchLine('Total VRAM 12288 MB')).toBeUndefined();
    expect(parseLaunchLine('{"event": "other"}')).toBeUndefined();
  });
});

const made: string[] = [];
/** A temp dir under .cache/tmp, removed after the test. */
const tempDir = async (prefix: string): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
};
afterEach(async () => {
  await Promise.all(
    made.splice(0).map((dir) => rm(dir, { recursive: true, force: true, maxRetries: 5 })),
  );
});

describe('makeEngineRecordFile', () => {
  it('writes, reads and clears to null without deleting the file', async () => {
    const dir = await tempDir('engine-record-');
    const file = join(dir, 'run', 'engine.json');
    const store = makeEngineRecordFile(file);
    const record = { port: 9241, launcher: facts(1), interpreter: facts(2), recordedAt: 'now' };

    expect(await store.read()).toBeUndefined();
    await store.write(record);
    expect(await store.read()).toEqual(record);
    await store.clear();
    expect(await store.read()).toBeUndefined();
    expect(await readFile(file, 'utf8')).toBe('null\n');
    await writeFile(file, '{ broken');
    expect(await store.read()).toBeUndefined();
  });
});

describe('readEngineInstall', () => {
  /** The files a real install leaves in `home` (empty), and the paths a record names them by. */
  const installedFiles = async (home: string) => {
    const paths = {
      home,
      python: join(home, '.venv', 'Scripts', 'python.exe'),
      launch: join(home, 'launch.py'),
      comfyDir: join(home, 'ComfyUI'),
      modelPaths: join(home, 'extra_model_paths.yaml'),
    };
    await mkdir(dirname(paths.python), { recursive: true });
    await mkdir(paths.comfyDir, { recursive: true });
    await Promise.all([
      writeFile(paths.python, ''),
      writeFile(paths.launch, ''),
      writeFile(join(paths.comfyDir, 'main.py'), ''),
    ]);
    return paths;
  };

  it('reads the paths from install.json (a BOM is fine)', async () => {
    const home = await tempDir('engine-home-');
    const paths = await installedFiles(home);
    await writeFile(
      join(home, 'install.json'),
      `\uFEFF${JSON.stringify({
        comfyui: { tag: 'v0.40.0', commit: 'abc' },
        lock: { sha256: 'e'.repeat(64) },
        paths: { ...paths, uvCacheDir: 'u' },
      })}`,
    );
    // a record from before the torch builds is the cu130 engine with the CUDA device its check found
    await expect(readEngineInstall(home)).resolves.toEqual({
      ...paths,
      comfyuiTag: 'v0.40.0',
      comfyuiCommit: 'abc',
      packs: [],
      lockSha256: 'e'.repeat(64),
      torch: { build: 'cu130', device: { kind: 'cuda', name: null, totalMb: null } },
    });
  });

  it.each([
    [{ cudaAvailable: false }, { build: 'cu130', device: null }],
    [
      { build: 'rocm', device: { kind: 'hip', name: 'AMD Radeon RX 7900 XTX', totalMb: 24_560 } },
      { build: 'rocm', device: { kind: 'hip', name: 'AMD Radeon RX 7900 XTX', totalMb: 24_560 } },
    ],
    [
      { build: 'cpu', device: null },
      { build: 'cpu', device: null },
    ],
    [
      { build: 'a-build-from-the-future' },
      { build: 'cu130', device: expect.any(Object) as unknown },
    ],
  ])('reads the torch of a record that says %j', async (torch, expected) => {
    const home = await tempDir('engine-home-');
    const paths = await installedFiles(home);
    await writeFile(
      join(home, 'install.json'),
      JSON.stringify({
        comfyui: { tag: 'v0.40.0', commit: 'abc' },
        lock: { sha256: 'e'.repeat(64) },
        torch,
        paths,
      }),
    );
    expect((await readEngineInstall(home)).torch).toEqual(expected);
  });

  /** Writes an `install.json` that names `named` as its home into `home`, with the real files named and `files` as its list. */
  const writeRecord = async (
    home: string,
    named: string,
    files?: readonly string[],
  ): Promise<void> =>
    writeFile(
      join(home, 'install.json'),
      JSON.stringify({
        comfyui: { tag: 'v0.40.0', commit: 'abc' },
        lock: { sha256: 'e'.repeat(64) },
        ...(files === undefined ? {} : { files }),
        paths: { ...(await installedFiles(home)), home: named },
      }),
    );

  it('reads an engine deleted by hand, whole or in part, as not installed', async () => {
    const home = await tempDir('engine-gone-');
    await writeRecord(home, home, [
      'ComfyUI/main.py',
      '.venv/Scripts/python.exe',
      'python/cpython-x',
    ]);
    await mkdir(join(home, 'python', 'cpython-x'), { recursive: true });
    await expect(readEngineInstall(home)).resolves.toMatchObject({ comfyuiTag: 'v0.40.0' });

    await rm(join(home, 'python'), { recursive: true });
    await expect(readEngineInstall(home)).rejects.toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      message: expect.stringContaining('python/cpython-x') as unknown,
    });
  });

  it('reads a record again once it is replaced (a sync), and its files on every read', async () => {
    const home = await tempDir('engine-sync-');
    await writeRecord(home, home, ['launch.py']);
    await expect(readEngineInstall(home)).resolves.toMatchObject({ comfyuiTag: 'v0.40.0' });

    const file = join(home, 'install.json');
    const record = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    // a sync replaces the file (a new inode), as the writer does: an in-place rewrite of the same size inside one clock tick is no replacement
    await writeFile(
      `${file}.new`,
      JSON.stringify({ ...record, comfyui: { tag: 'v0.41.0', commit: 'def' } }),
    );
    await rename(`${file}.new`, file);
    await expect(readEngineInstall(home)).resolves.toMatchObject({ comfyuiTag: 'v0.41.0' });

    await rm(join(home, 'launch.py'));
    await expect(readEngineInstall(home)).rejects.toMatchObject({ code: 'ENGINE_UNAVAILABLE' });
    await rm(file);
    await expect(readEngineInstall(home)).rejects.toMatchObject({ code: 'ENGINE_UNAVAILABLE' });
  });

  it('checks a record from before the list by its launcher, checkout entry and Python', async () => {
    const home = await tempDir('engine-legacy-');
    await writeRecord(home, home);
    await expect(readEngineInstall(home)).resolves.toMatchObject({ comfyuiTag: 'v0.40.0' });

    await rm(join(home, '.venv'), { recursive: true });
    await expect(readEngineInstall(home)).rejects.toMatchObject({ code: 'ENGINE_UNAVAILABLE' });
  });

  it('reads a record that spells its own home another way (case, slashes, a trailing separator)', async () => {
    const home = await tempDir('engine-spelling-');
    await writeRecord(home, `${home.toUpperCase().replaceAll('\\', '/')}/`);
    await expect(readEngineInstall(home)).resolves.toMatchObject({ comfyuiTag: 'v0.40.0' });
  });

  it('reads a record that names another folder as "not installed here" (a copied engine home)', async () => {
    const oldHome = await tempDir('engine-old-');
    const copied = await tempDir('engine-copied-');
    await writeRecord(copied, oldHome);
    await expect(readEngineInstall(copied)).rejects.toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      message: expect.stringContaining(oldHome) as unknown,
    });
  });

  it('fails with ENGINE_UNAVAILABLE when the engine is not installed', async () => {
    const home = await tempDir('engine-none-');
    await expect(readEngineInstall(home)).rejects.toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      message: expect.stringMatching(/environment\.install/) as unknown,
    });
  });

  it.each([
    ['cut-off JSON', '{"comfyui": {"tag": "v0.40.0",'],
    ['a trailing comma', '{"comfyui": {"tag": "v0.40.0", "commit": "c",},}'],
    ['the wrong shape', '{"comfyui": 1}'],
    ['an empty file', ''],
  ])('fails with ENGINE_UNAVAILABLE on %s, never a raw SyntaxError', async (_name, text) => {
    const home = await tempDir('engine-bad-');
    await writeFile(join(home, 'install.json'), text, 'utf8');
    await expect(readEngineInstall(home)).rejects.toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      message: expect.stringMatching(/not an engine install record/) as unknown,
    });
  });
});
