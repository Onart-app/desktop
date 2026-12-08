import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  engineFolderLimits,
  engineFolderLimitsOf,
  SITE_PACKAGES_DEEPEST,
  WINDOWS_PATH_LIMIT,
} from './deepest-path.ts';

import type { EngineSources } from './deepest-path.ts';
import type { FileList } from './engine-pins.ts';

const SHA = 'a'.repeat(64);
const COMFY = '1'.repeat(40);
const PACK = '2'.repeat(40);
const source = (commit: string, extra: object = {}) => ({
  repo: 'o/r',
  commit,
  url: 'https://x.test/a.tar.gz',
  sha256: SHA,
  size: 1,
  ...extra,
});
const list = (commit: string, ...paths: string[]): FileList => ({
  commit,
  files: paths.map((path) => ({ path, size: 1, sha256: SHA })),
});

/** The sources of a scratch engine whose packages are shallow, so a deep file of ComfyUI or a pack decides. */
const sources = (comfy: string[], pack: string[]): EngineSources => ({
  pins: {
    comfyui: { ...source(COMFY), tag: 'v1.2.3' },
    packs: [{ ...source(PACK), name: 'Pack' }],
  },
  fileLists: new Map([
    [COMFY, list(COMFY, ...comfy)],
    [PACK, list(PACK, ...pack)],
  ]),
  wheelFiles: ['a-1-py3-none-any.whl'],
  python: {
    version: '3.12.13',
    uv: '0.11.0',
    release: '20260610',
    file: 'cpython.tar.gz',
    url: 'https://x.test/p.tar.gz',
    sha256: SHA,
    size: 1,
  },
});

/** Characters of `\.venv\Lib\site-packages\` and what the venv's deepest path adds. */
const VENV = '\\.venv\\Lib\\site-packages\\'.length + SITE_PACKAGES_DEEPEST;

describe('the longest folders an engine install allows', () => {
  it('lets the venv decide while the engine files are shallow', () => {
    const limits = engineFolderLimitsOf(sources(['main.py'], ['a.py']));
    expect(limits.home).toBe(WINDOWS_PATH_LIMIT - VENV);
    // the folder for engines and models holds the build's home: \engines\comfy-<tag>-<8 characters>-<number>
    expect(limits.home - limits.local).toBe('\\engines\\comfy-v1.2.3-00000000-99'.length);
  });

  it('lets a deep file of a node pack decide, a Python file by its bytecode', () => {
    const deep = `${'d'.repeat(120)}/${'e'.repeat(60)}/mod.py`;
    const limits = engineFolderLimitsOf(sources(['main.py'], [deep]));
    const bytecode = `\\custom_nodes\\Pack\\${deep.replaceAll('/', '\\')}`.replace(
      /mod\.py$/,
      '__pycache__\\mod.cpython-312.pyc',
    );
    expect(limits.home).toBe(WINDOWS_PATH_LIMIT - bytecode.length);
    // a data file in the same place needs no bytecode: one character of the name decides less
    expect(
      engineFolderLimitsOf(sources(['main.py'], [deep.replace('mod.py', 'mod.json')])).home,
    ).toBeGreaterThan(limits.home);
  });

  it('is computed from the lists the app ships', async () => {
    const limits = await engineFolderLimits(
      join(import.meta.dirname, '../../../../../engines/comfy'),
    );
    expect(limits.home).toBeGreaterThan(0);
    expect(limits.local).toBeLessThan(limits.home);
  });
});
