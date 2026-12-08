import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  listProblem,
  parseLock,
  PythonArchiveSchema,
  WheelListSchema,
} from '../../packages/infra/src/engine/install/wheel-list.ts';
import { pythonArchiveOf, WINDOWS, writeLists } from './wheel-lists.ts';

import type { IndexFile, PackageIndex } from './wheel-lists.ts';

const sha = (digit: string): string => digit.repeat(64);

const LOCK = [
  'numpy==2.4.1 \\',
  `    --hash=sha256:${sha('a')} \\`,
  `    --hash=sha256:${sha('b')} \\`,
  `    --hash=sha256:${sha('c')}`,
  '    # via torch',
  'torch==2.10.0+cu130 \\',
  `    --hash=sha256:${sha('d')}`,
  'wget==3.2 \\',
  `    --hash=sha256:${sha('e')}`,
  '',
].join('\n');

const CONSTRAINTS = `setuptools==80.10.2 \\\n    --hash=sha256:${sha('f')}\n`;

const file = (name: string, hash: string, size?: number): IndexFile => ({
  file: name,
  url: `https://files.example/${name}`,
  sha256: hash,
  ...(size === undefined ? {} : { size }),
});

/** Indexes with a numpy for three platforms, a source-only package, and a torch that only the build's own index has. */
const fakeIndex = (asked: string[]): PackageIndex => ({
  pypi: (name) => {
    asked.push(`pypi ${name}`);
    const byName: Record<string, IndexFile[]> = {
      numpy: [
        file('numpy-2.4.1-cp312-cp312-manylinux_2_17_x86_64.whl', sha('a'), 10),
        file('numpy-2.4.1-cp312-cp312-win_amd64.whl', sha('b'), 20),
        file('numpy-2.4.1-cp313-cp313-win_amd64.whl', sha('c'), 30),
      ],
      wget: [file('wget-3.2.zip', sha('e'), 5)],
      setuptools: [file('setuptools-80.10.2-py3-none-any.whl', sha('f'), 7)],
    };
    return Promise.resolve(byName[name] ?? []);
  },
  simple: (index, name) => {
    asked.push(`simple ${index} ${name}`);
    return Promise.resolve(
      name === 'torch' ? [file('torch-2.10.0+cu130-cp312-cp312-win_amd64.whl', sha('d'))] : [],
    );
  },
  sizeOf: () => Promise.resolve(4242),
});

let scratch: string;
beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'wheel-lists-'));
  await writeFile(join(scratch, 'requirements.lock'), LOCK);
  await writeFile(join(scratch, 'build-constraints.txt'), CONSTRAINTS);
});
afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});

const archive = PythonArchiveSchema.parse({
  version: '3.12.13',
  uv: '0.13.7',
  release: '20260807',
  file: 'cpython-3.12.13+20260807-x86_64-pc-windows-msvc-install_only_stripped.tar.gz',
  url: 'https://files.example/20260807/cpython-3.12.13%2B20260807-x86_64-pc-windows-msvc-install_only_stripped.tar.gz',
  sha256: sha('9'),
  size: 22_000_000,
});

describe('the file lists of a build', () => {
  it('names, for each pin of the lock and the build constraints, the one file for Windows whose sha256 the lock allows', async () => {
    const asked: string[] = [];
    await writeLists({
      resources: scratch,
      builds: [{ lock: 'requirements.lock', torchIndex: 'https://torch.example/whl/cu130' }],
      index: fakeIndex(asked),
      platform: WINDOWS,
      archive: () => Promise.resolve(archive),
      out: () => undefined,
    });
    const list = WheelListSchema.parse(
      JSON.parse(await readFile(join(scratch, 'requirements.files.json'), 'utf8')),
    );
    expect(list.files.map((one) => [one.name, one.file, one.size])).toEqual([
      ['numpy', 'numpy-2.4.1-cp312-cp312-win_amd64.whl', 20],
      ['torch', 'torch-2.10.0+cu130-cp312-cp312-win_amd64.whl', 4242],
      ['wget', 'wget-3.2.zip', 5],
      ['setuptools', 'setuptools-80.10.2-py3-none-any.whl', 7],
    ]);
    expect(listProblem([...parseLock(LOCK), ...parseLock(CONSTRAINTS)], list)).toBeUndefined();
    expect(asked).toContain('simple https://torch.example/whl/cu130 torch');
    expect(JSON.parse(await readFile(join(scratch, 'python-archive.json'), 'utf8'))).toEqual(
      archive,
    );
  });

  it('stops at a pin no index has a file for that its lock allows', async () => {
    const index: PackageIndex = {
      ...fakeIndex([]),
      pypi: () => Promise.resolve([file('numpy-2.4.1-cp312-cp312-win_amd64.whl', sha('0'), 1)]),
    };
    await expect(
      writeLists({
        resources: scratch,
        builds: [{ lock: 'requirements.lock', torchIndex: 'https://torch.example/whl/cu130' }],
        index,
        platform: WINDOWS,
        archive: () => Promise.resolve(archive),
        out: () => undefined,
      }),
    ).rejects.toThrow(/numpy 2\.4\.1/);
  });
});

describe('the Python archive', () => {
  it('is the file uv lists for the version, its release and name read from the URL', async () => {
    const run = (spec: {
      args: readonly string[];
    }): Promise<{ code: number; stdout: string; stderr: string }> =>
      Promise.resolve({
        code: 0,
        stdout:
          spec.args[0] === '--version'
            ? 'uv 0.13.7 (316c827e0 2026-11-03 x86_64-pc-windows-msvc)'
            : JSON.stringify([{ version: '3.12.13', url: archive.url }]),
        stderr: '',
      });
    const found = await pythonArchiveOf(
      '3.12.13',
      run,
      () => Promise.resolve({ sha256: archive.sha256, size: archive.size }),
      { uv: 'uv', cwd: scratch, env: {} },
    );
    expect(found).toEqual(archive);
  });
});
