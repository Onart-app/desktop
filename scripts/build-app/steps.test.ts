import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { VC_RUNTIME_FILES } from '../../packages/infra/src/engine/install/vc-runtime.ts';

import { buildPlan, requiredFiles } from './plan.ts';
import {
  bundleVcRuntime,
  copyEngineFiles,
  copySharp,
  fetchPinned,
  findRepoPaths,
  prepareOutDir,
  sha256Of,
  writeMarker,
} from './steps.ts';

const REPO = join(import.meta.dirname, '..', '..');
const scratch = mkdtempSync(join(tmpdir(), 'build-steps-'));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  );

describe('findRepoPaths', () => {
  it('reports text files that name the repo in any spelling and skips the rest', () => {
    const dir = join(scratch, 'scan');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'a.mjs'), 'const p = "E:\\\\MyStudio\\\\data";');
    writeFileSync(join(dir, 'b.json'), '{"p":"/mnt/e/mystudio/x"}');
    writeFileSync(join(dir, 'c.mjs'), 'const x = "OnartCutout";');
    writeFileSync(join(dir, 'd.exe'), 'E:\\MyStudio');
    expect(findRepoPaths(dir, 'E:\\MyStudio').sort()).toEqual(['a.mjs', 'b.json']);
  });
});

describe('sha256Of', () => {
  it('hashes a file', async () => {
    const file = join(scratch, 'abc.txt');
    writeFileSync(file, 'abc');
    expect(await sha256Of(file)).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('prepareOutDir', () => {
  it('refuses a non-empty folder that is not a bundle and leaves it alone', () => {
    const plan = buildPlan(REPO, join(scratch, 'foreign'), '0.0.0', '0.0.0+test');
    mkdirSync(plan.outDir, { recursive: true });
    writeFileSync(join(plan.outDir, 'keep.txt'), 'mine');
    expect(() => {
      prepareOutDir(plan);
    }).toThrow(/not empty/);
    expect(existsSync(join(plan.outDir, 'keep.txt'))).toBe(true);
  });

  it('empties only the folders of an earlier bundle', () => {
    const plan = buildPlan(REPO, join(scratch, 'again'), '0.0.0', '0.0.0+test');
    writeMarker(plan);
    writeFileSync(join(plan.bundleDir, 'main.mjs'), 'old');
    mkdirSync(join(plan.outDir, 'notes'), { recursive: true });
    writeFileSync(join(plan.outDir, 'notes', 'x.txt'), 'not ours');
    prepareOutDir(plan);
    expect(existsSync(plan.bundleDir)).toBe(false);
    expect(existsSync(join(plan.outDir, 'notes', 'x.txt'))).toBe(true);
  });
});

describe('copySharp', () => {
  it('copies the binding’s three library files and no sharp sources', () => {
    const plan = buildPlan(REPO, join(scratch, 'sharp'), '0.0.0', '0.0.0+test');
    copySharp(plan);
    const shipped = filesUnder(plan.nodeModules).map((file) => relative(plan.nodeModules, file));
    const binding = shipped.filter((file) =>
      file.startsWith(join('@img', 'sharp-win32-x64', 'lib')),
    );
    expect(binding.map((file) => file.split('\\').pop()).sort()).toEqual([
      'libvips-42.dll',
      'libvips-cpp-8.18.7.dll',
      'sharp-win32-x64-0.35.5.node',
    ]);
    expect(shipped.some((file) => file.startsWith(join('sharp', 'src')))).toBe(false);
    expect(shipped).toContain(join('sharp', 'package.json'));
    expect(shipped).toContain(join('semver', 'index.js'));
  });
});

describe('copyEngineFiles', () => {
  it('ships the installer files and the custom node without its tests', () => {
    const plan = buildPlan(REPO, join(scratch, 'engine-out'), '0.0.0', '0.0.0+test');
    copyEngineFiles(plan);
    const shipped = filesUnder(join(plan.outDir, 'engine')).map((file) =>
      relative(join(plan.outDir, 'engine'), file),
    );
    for (const file of ['launch.py', 'requirements.lock', 'model-paths.template.yaml']) {
      expect(shipped).toContain(file);
    }
    expect(shipped).toContain(join('custom_nodes', 'onart_ops', '__init__.py'));
    expect(shipped.some((file) => file.includes('tests') || file.includes('__pycache__'))).toBe(
      false,
    );
  });
});

describe('bundleVcRuntime', () => {
  const system = (names: readonly string[]): string => {
    const dir = join(scratch, `system-${String(names.length)}`);
    mkdirSync(dir, { recursive: true });
    for (const name of names) writeFileSync(join(dir, name), `system ${name}`);
    return dir;
  };

  /** A plan whose runtime DLLs come from the fake system folder `from`, never the real System32. */
  const withSystemFolder = (out: string, from: string) => {
    const plan = buildPlan(REPO, join(scratch, out), '0.0.0', '0.0.0+test');
    return { ...plan, vc: { ...plan.vc, from } };
  };

  it('puts the three DLLs in resources/vc, read-only, and a later build clears them', () => {
    const plan = withSystemFolder('vc-out', system(VC_RUNTIME_FILES));
    writeMarker(plan);
    bundleVcRuntime(plan);
    expect(readdirSync(plan.vc.dir).sort()).toEqual([...VC_RUNTIME_FILES].sort());
    expect(requiredFiles(false)).toEqual(
      expect.arrayContaining(VC_RUNTIME_FILES.map((name) => join('vc', name))),
    );
    expect(() => {
      writeFileSync(join(plan.vc.dir, 'msvcp140.dll'), 'changed');
    }).toThrow();
    prepareOutDir(plan);
    expect(existsSync(plan.vc.dir)).toBe(false);
  });

  it('fails the build naming the DLL the system folder lacks', () => {
    const plan = withSystemFolder('vc-lacking', system(['msvcp140.dll', 'vcruntime140.dll']));
    expect(() => {
      bundleVcRuntime(plan);
    }).toThrow(/vcruntime140_1\.dll/);
  });
});

describe('fetchPinned', () => {
  const bytes = Buffer.from('abc');
  const pin = {
    url: 'https://example.test/uv.zip',
    sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  };
  const serving = (body: Buffer) => {
    const calls: string[] = [];
    const fetcher = ((url: string) => {
      calls.push(url);
      return Promise.resolve(new Response(new Uint8Array(body)));
    }) as unknown as typeof fetch;
    return { calls, fetcher };
  };

  it('keeps bytes that match the pin, and reuses the file on the next build', async () => {
    const file = join(scratch, 'pinned', 'ok', 'uv.zip');
    const first = serving(bytes);
    await fetchPinned(pin, file, first.fetcher);
    expect(await sha256Of(file)).toBe(pin.sha256);
    const second = serving(bytes);
    await fetchPinned(pin, file, second.fetcher);
    expect([first.calls.length, second.calls.length]).toEqual([1, 0]);
  });

  it('refuses bytes that differ from the pin and writes nothing', async () => {
    const file = join(scratch, 'pinned', 'bad', 'uv.zip');
    await expect(fetchPinned(pin, file, serving(Buffer.from('changed')).fetcher)).rejects.toThrow(
      /the pin is ba7816/,
    );
    expect(existsSync(file)).toBe(false);
  });
});
