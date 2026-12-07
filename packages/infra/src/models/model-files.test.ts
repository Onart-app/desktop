import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeModelCatalog } from '@onart/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeLoraHashFile } from '../loras/lora-hash-file.ts';
import { makeModelFiles, modelRootAnswers } from './model-files.ts';

import type { ModelFiles, ModelTarget } from '@onart/core';

const CONTENT = 'model-bytes';
const SHA = createHash('sha256').update(CONTENT).digest('hex');
const TARGET: ModelTarget = {
  id: 'fake-model',
  kind: 'model',
  files: [
    { role: 'vae', name: 'vae.safetensors', folder: 'vae', bytes: CONTENT.length, sha256: SHA },
  ],
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), '6.5b-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const put = (root: string, content: string): string => {
  const file = join(dir, root, 'vae', 'vae.safetensors');
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
  return file;
};

/** A listing of every path below `dir` with its size and mtime: proves nothing was written. */
const snapshot = (): string[] =>
  readdirSync(dir, { recursive: true })
    .map((entry) => {
      const name = String(entry);
      const { size, mtimeMs } = statSync(join(dir, name));
      return [name, String(size), String(mtimeMs)].join(':');
    })
    .sort();

/** `ModelFiles` that counts `hash` calls. */
const counting = (): ModelFiles & { hashes: number } => {
  const real = makeModelFiles();
  const wrapped = {
    hashes: 0,
    locate: (root: string, folder: string, name: string) => real.locate(root, folder, name),
    hash: (path: string) => {
      wrapped.hashes += 1;
      return real.hash(path);
    },
  };
  return wrapped;
};

describe('makeModelFiles', () => {
  it('locates a file by folder and name, and ignores a folder', async () => {
    const file = put('a', CONTENT);
    const files = makeModelFiles();
    expect(await files.locate(join(dir, 'a'), 'vae', 'vae.safetensors')).toMatchObject({
      path: file,
      sizeBytes: CONTENT.length,
    });
    expect(await files.locate(join(dir, 'a'), 'vae', 'nope.safetensors')).toBeUndefined();
    expect(await files.locate(join(dir, 'a'), '', 'vae')).toBeUndefined();
    expect(await files.locate(join(dir, 'none'), 'vae', 'vae.safetensors')).toBeUndefined();
    expect(await files.hash(file)).toBe(SHA);
  });

  it('finds a file where the engine does: the folder first, then its alias', async () => {
    const root = join(dir, 'aliased');
    mkdirSync(join(root, 'unet'), { recursive: true });
    writeFileSync(join(root, 'unet', 'm.safetensors'), CONTENT);
    const files = makeModelFiles();
    expect(await files.locate(root, 'diffusion_models', 'm.safetensors')).toMatchObject({
      folder: 'unet',
      path: join(root, 'unet', 'm.safetensors'),
    });
    mkdirSync(join(root, 'diffusion_models'), { recursive: true });
    writeFileSync(join(root, 'diffusion_models', 'm.safetensors'), CONTENT);
    expect(await files.locate(root, 'diffusion_models', 'm.safetensors')).toMatchObject({
      folder: 'diffusion_models',
    });
  });

  it('locates two variant files of one folder independently', async () => {
    const other = 'other-bytes!';
    const otherSha = createHash('sha256').update(other).digest('hex');
    const folder = join(dir, 'own', 'diffusion_models');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'model_int8.safetensors'), CONTENT);
    const files = makeModelFiles();
    const root = join(dir, 'own');
    expect(await files.locate(root, 'diffusion_models', 'model_int8.safetensors')).toMatchObject({
      sizeBytes: CONTENT.length,
    });
    expect(await files.locate(root, 'diffusion_models', 'model_bf16.safetensors')).toBeUndefined();
    writeFileSync(join(folder, 'model_bf16.safetensors'), other);
    expect(await files.locate(root, 'diffusion_models', 'model_bf16.safetensors')).toMatchObject({
      sizeBytes: other.length,
    });
    expect(await files.hash(join(folder, 'model_int8.safetensors'))).toBe(SHA);
    expect(await files.hash(join(folder, 'model_bf16.safetensors'))).toBe(otherSha);
  });

  it('counts only the chosen variant for `complete` when the other one is absent', async () => {
    const variant = (id: string, chosen: boolean) => ({
      id,
      label: id.toUpperCase(),
      origin: 'official' as const,
      cpu: false,
      default: id === 'int8',
      chosen,
    });
    const spec = (id: string, chosen: boolean) => ({
      role: 'diffusion',
      variant: variant(id, chosen),
      name: `model_${id}.safetensors`,
      folder: 'diffusion_models',
      bytes: CONTENT.length,
      sha256: SHA,
    });
    const folder = join(dir, 'own', 'diffusion_models');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'model_int8.safetensors'), CONTENT);
    const catalog = makeModelCatalog({
      files: makeModelFiles(),
      hashes: makeLoraHashFile(join(dir, 'cache.json')),
      roots: () => [{ path: join(dir, 'own'), readOnly: false }],
    });
    const target: ModelTarget = {
      id: 'fake-model',
      kind: 'model',
      files: [spec('int8', true), spec('bf16', false)],
    };
    const [status] = await catalog.check([target]);
    expect(status?.files.map((file) => file.status.state)).toEqual(['present', 'missing']);
    expect(status?.complete).toBe(true);
    const [flipped] = await catalog.check([
      { ...target, files: [spec('int8', false), spec('bf16', true)] },
    ]);
    expect(flipped?.complete).toBe(false);
  });

  it('judges real files: present in a read-only root, nothing written there', async () => {
    const file = put('desktop', CONTENT);
    const before = snapshot();
    const catalog = makeModelCatalog({
      files: makeModelFiles(),
      hashes: makeLoraHashFile(join(dir, 'cache', 'models.json')),
      roots: () => [{ path: join(dir, 'desktop'), readOnly: true }],
    });
    const [status] = await catalog.check([TARGET]);
    expect(status?.files[0]?.status).toEqual({
      state: 'present',
      root: join(dir, 'desktop'),
      readOnly: true,
      path: file,
    });
    expect(snapshot().filter((entry) => entry.startsWith('desktop'))).toEqual(
      before.filter((entry) => entry.startsWith('desktop')),
    );
    expect(readFileSync(file, 'utf8')).toBe(CONTENT);
  });

  it('says a root can answer when it stands or is plainly not there, and cannot through a link whose target is gone', async () => {
    const target = join(dir, 'target');
    const link = join(dir, 'link');
    mkdirSync(target);
    symlinkSync(target, link, 'junction');
    expect(await modelRootAnswers(link)).toBe(true);
    expect(await modelRootAnswers(join(dir, 'never', 'made'))).toBe(true);
    rmSync(target, { recursive: true });
    expect(await modelRootAnswers(link)).toBe(false);
    expect(await modelRootAnswers(join(link, 'models'))).toBe(false);
    rmSync(link);
  });

  it('calls a wrong size damaged', async () => {
    put('own', `${CONTENT}+`);
    const catalog = makeModelCatalog({
      files: makeModelFiles(),
      hashes: makeLoraHashFile(join(dir, 'cache.json')),
      roots: () => [{ path: join(dir, 'own'), readOnly: false }],
    });
    const [status] = await catalog.check([TARGET]);
    expect(status?.files[0]?.status).toMatchObject({ state: 'damaged', reason: 'size' });
  });

  it('hashes a file once across calls and catalogs, and again after its mtime changes', async () => {
    const file = put('own', CONTENT);
    const cacheFile = join(dir, 'cache', 'models.json');
    const files = counting();
    const roots = () => [{ path: join(dir, 'own'), readOnly: false }];
    const make = () => makeModelCatalog({ files, hashes: makeLoraHashFile(cacheFile), roots });
    await make().check([TARGET]);
    await make().check([TARGET]);
    expect(files.hashes).toBe(1);
    utimesSync(file, new Date(), new Date(Date.now() + 60_000));
    await make().check([TARGET]);
    expect(files.hashes).toBe(2);
  });
});
