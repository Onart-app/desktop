import { describe, expect, it } from 'vitest';

import {
  FAKE_SOURCES,
  makeFakeAdapter,
  makeMemoryLoraHashCache,
  makeMemoryModelFiles,
} from '../../testing/index.ts';
import { modelTargets } from '../domain/targets.ts';
import { makeModelCatalog } from './model-catalog.ts';
import { makeGetModelFiles } from './model-use-cases.ts';

import type { ModelTarget } from '../domain/targets.ts';
import type { ModelRoot } from './ports.ts';

const DESKTOP: ModelRoot = { path: 'C:\\Desktop\\models', readOnly: true };
const OWN: ModelRoot = { path: 'E:\\Models', readOnly: false };
const SHA = 'a'.repeat(64);
const OTHER_SHA = 'b'.repeat(64);

const TARGET: ModelTarget = {
  id: 'fake-model',
  kind: 'model',
  files: [{ role: 'vae', name: 'vae.safetensors', folder: 'vae', bytes: 100, sha256: SHA }],
};
const PATH = `${DESKTOP.path}\\vae\\vae.safetensors`;

const setup = (roots: ModelRoot[] = [DESKTOP, OWN]) => {
  const files = makeMemoryModelFiles();
  const hashes = makeMemoryLoraHashCache();
  const errors: string[] = [];
  const catalog = makeModelCatalog({
    files,
    hashes,
    roots: () => roots,
    onHashError: (path) => errors.push(path),
  });
  return { files, hashes, errors, catalog };
};

const stateOf = async (catalog: ReturnType<typeof setup>['catalog']) =>
  (await catalog.check([TARGET]))[0]?.files[0]?.status;

describe('makeModelCatalog', () => {
  it('names the alias a file lies in, so a delete reaches it; a missing file keeps the folder it downloads to', async () => {
    const { files } = setup();
    const catalog = makeModelCatalog({
      files: { ...files, locate: (root, _folder, name) => files.locate(root, 'unet', name) },
      hashes: makeMemoryLoraHashCache(),
      roots: () => [OWN],
    });
    const wanted: ModelTarget = {
      ...TARGET,
      files: [
        { role: 'diffusion', name: 'm', folder: 'diffusion_models', bytes: 100, sha256: SHA },
      ],
    };
    expect((await catalog.check([wanted]))[0]?.files[0]).toMatchObject({
      folder: 'diffusion_models',
      status: { state: 'missing' },
    });
    files.put(`${OWN.path}\\unet\\m`, { sizeBytes: 100, sha256: SHA });
    expect((await catalog.check([wanted]))[0]?.files[0]).toMatchObject({
      folder: 'unet',
      status: { state: 'present' },
    });
  });

  it('reports a missing file', async () => {
    const { catalog } = setup();
    expect(await catalog.check([TARGET])).toMatchObject([
      { id: 'fake-model', complete: false, files: [{ status: { state: 'missing' } }] },
    ]);
  });

  it('counts a file in a read-only root as present and flags the root', async () => {
    const { catalog, files } = setup();
    files.put(PATH, { sizeBytes: 100, sha256: SHA });
    expect(await stateOf(catalog)).toEqual({
      state: 'present',
      root: DESKTOP.path,
      readOnly: true,
      path: PATH,
    });
  });

  it('calls a wrong size damaged without hashing', async () => {
    const { catalog, files } = setup();
    files.put(PATH, { sizeBytes: 99, sha256: SHA });
    expect(await stateOf(catalog)).toMatchObject({ state: 'damaged', reason: 'size' });
    expect(files.hashed).toEqual([]);
  });

  it('calls a wrong sha256 damaged', async () => {
    const { catalog, files } = setup();
    files.put(PATH, { sizeBytes: 100, sha256: OTHER_SHA });
    expect(await stateOf(catalog)).toMatchObject({ state: 'damaged', reason: 'sha256' });
  });

  it('keeps a damaged earlier copy as damaged: the engine would load it, not the later whole one', async () => {
    const { catalog, files } = setup();
    files.put(PATH, { sizeBytes: 50, sha256: SHA });
    files.put(`${OWN.path}\\vae\\vae.safetensors`, { sizeBytes: 100, sha256: SHA });
    expect(await stateOf(catalog)).toMatchObject({ state: 'damaged', reason: 'size', path: PATH });
  });

  it('tells the sha256 of a hand-placed file in the first root that holds it, reading it once', async () => {
    const { catalog, files } = setup();
    files.put(`${OWN.path}\\upscale_models\\sub\\mine.pth`, { sizeBytes: 100, sha256: SHA });

    expect(await catalog.hashOf('upscale_models/sub', 'mine.pth')).toBe(SHA);
    expect(await catalog.hashOf('upscale_models/sub', 'mine.pth')).toBe(SHA);
    expect(await catalog.hashOf('upscale_models', 'absent.pth')).toBeUndefined();
    expect(files.hashed).toHaveLength(1);
  });

  it('hashes once across calls and across catalogs sharing the cache', async () => {
    const { catalog, files, hashes } = setup();
    files.put(PATH, { sizeBytes: 100, sha256: SHA });
    await stateOf(catalog);
    await stateOf(catalog);
    expect(files.hashed).toHaveLength(1);
    const again = makeModelCatalog({ files, hashes, roots: () => [DESKTOP] });
    await again.check([TARGET]);
    expect(files.hashed).toHaveLength(1);
  });

  it('survives a failed hash-cache save and saves again on the next check', async () => {
    const { files, hashes } = setup();
    let saves = 0;
    let failing = true;
    const errors: string[] = [];
    const flaky = {
      load: () => hashes.load(),
      save: async (records: Parameters<typeof hashes.save>[0]) => {
        saves += 1;
        if (failing) {
          throw new Error('EPERM');
        }
        await hashes.save(records);
      },
    };
    const catalog = makeModelCatalog({
      files,
      hashes: flaky,
      roots: () => [DESKTOP],
      onHashError: (path) => errors.push(path),
    });
    files.put(PATH, { sizeBytes: 100, sha256: SHA });
    expect(await stateOf(catalog)).toMatchObject({ state: 'present' });
    expect(saves).toBe(1);
    expect(errors).toEqual(['the hash cache']);
    failing = false;
    expect(await stateOf(catalog)).toMatchObject({ state: 'present' });
    expect(saves).toBe(2);
    expect(files.hashed).toHaveLength(1);
  });

  it('hashes once for two overlapping checks', async () => {
    const { catalog, files } = setup();
    files.put(PATH, { sizeBytes: 100, sha256: SHA });
    await Promise.all([catalog.check([TARGET]), catalog.check([TARGET])]);
    expect(files.hashed).toHaveLength(1);
  });

  it('hashes again when the mtime changes', async () => {
    const { catalog, files } = setup();
    files.put(PATH, { sizeBytes: 100, mtimeMs: 1, sha256: SHA });
    await stateOf(catalog);
    files.put(PATH, { sizeBytes: 100, mtimeMs: 2, sha256: OTHER_SHA });
    expect(await stateOf(catalog)).toMatchObject({ state: 'damaged', reason: 'sha256' });
    expect(files.hashed).toHaveLength(2);
  });

  it('calls an unreadable file damaged and does not retry it until it changes', async () => {
    const { catalog, files, errors } = setup();
    files.put(PATH, { sizeBytes: 100, sha256: SHA });
    files.failHash(PATH);
    expect(await stateOf(catalog)).toMatchObject({ state: 'damaged', reason: 'unreadable' });
    expect(await stateOf(catalog)).toMatchObject({ state: 'damaged', reason: 'unreadable' });
    expect(errors).toEqual([PATH]);
    files.put(PATH, { sizeBytes: 100, mtimeMs: 5, sha256: SHA });
    expect(await stateOf(catalog)).toMatchObject({ state: 'present' });
  });

  it('follows the roots as they change between calls', async () => {
    const roots: ModelRoot[] = [];
    const files = makeMemoryModelFiles();
    const catalog = makeModelCatalog({
      files,
      hashes: makeMemoryLoraHashCache(),
      roots: () => roots,
    });
    files.put(PATH, { sizeBytes: 100, sha256: SHA });
    expect(await stateOf(catalog)).toEqual({ state: 'missing' });
    roots.push(DESKTOP);
    expect(await stateOf(catalog)).toMatchObject({ state: 'present' });
  });
});

describe('makeGetModelFiles', () => {
  it('builds targets from manifest sources and the post-processing list', async () => {
    const base = makeFakeAdapter().manifest;
    const manifest = makeFakeAdapter(undefined, FAKE_SOURCES).manifest;
    const { files, catalog } = setup();
    for (const [folder, name, sizeBytes, sha256] of [
      ['diffusion_models', 'fake_int8.safetensors', 200, '8'],
      ['text_encoders', 'fake_te_int8.safetensors', 150, 'd'],
      ['vae', 'fake_vae.safetensors', 50, 'e'],
    ] as const) {
      files.put(`${DESKTOP.path}\\${folder}\\${name}`, { sizeBytes, sha256: sha256.repeat(64) });
    }
    const list = makeGetModelFiles({
      catalog,
      manifests: () => [manifest, base],
      postprocess: () => [
        {
          kind: 'upscale-2048',
          file: 'up.pth',
          source: {
            url: 'https://huggingface.co/o/r/resolve/0123456789abcdef0123456789abcdef01234567/up.pth',
            bytes: 7,
            sha256: SHA,
            folder: 'upscale_models',
          },
        },
      ],
    });
    const result = await list();
    expect(result.map((t) => [t.id, t.kind, t.complete])).toEqual([
      [manifest.id, 'model', true],
      ['upscale-2048', 'postprocess', false],
    ]);
    expect(result[0]?.files.map((f) => `${f.role}/${String(f.variant?.id)}`)).toEqual([
      'diffusion/bf16',
      'diffusion/int8',
      'diffusion/int4',
      'textEncoder/bf16',
      'textEncoder/int8',
      'vae/bf16',
    ]);
  });

  it('asks the user’s choice on every call', async () => {
    const manifest = makeFakeAdapter(undefined, FAKE_SOURCES).manifest;
    const { files, catalog } = setup();
    files.put(`${DESKTOP.path}\\diffusion_models\\fake_int4.safetensors`, {
      sizeBytes: 100,
      sha256: '4'.repeat(64),
    });
    let chosen: Record<string, Record<string, string>> = {};
    const list = makeGetModelFiles({
      catalog,
      manifests: () => [manifest],
      postprocess: () => [],
      chosen: () => chosen,
    });

    const chosenOf = async () =>
      (await list())[0]?.files.filter((f) => f.variant?.chosen).map((f) => f.variant?.id);
    expect(await chosenOf()).toEqual(['int8', 'int8', 'bf16']);
    chosen = { [manifest.id]: { diffusion: 'int4' } };
    expect(await chosenOf()).toEqual(['int4', 'int8', 'bf16']);
  });
});

describe('the catalog over the variants of one role', () => {
  const manifest = makeFakeAdapter(undefined, FAKE_SOURCES).manifest;
  const at = (folder: string, name: string) => `${DESKTOP.path}\\${folder}\\${name}`;
  const putOthers = (files: ReturnType<typeof setup>['files']) => {
    files.put(at('text_encoders', 'fake_te_int8.safetensors'), {
      sizeBytes: 150,
      sha256: 'd'.repeat(64),
    });
    files.put(at('vae', 'fake_vae.safetensors'), { sizeBytes: 50, sha256: 'e'.repeat(64) });
  };

  it('judges each variant file on its own and is complete when the chosen ones are present', async () => {
    const { catalog, files } = setup();
    putOthers(files);
    files.put(at('diffusion_models', 'fake_int4.safetensors'), {
      sizeBytes: 100,
      sha256: '4'.repeat(64),
    });

    const [missingDefault] = await catalog.check(modelTargets([manifest], []));
    const stateOfVariant = (id: string) =>
      missingDefault?.files.find((f) => f.role === 'diffusion' && f.variant?.id === id)?.status
        .state;
    expect(stateOfVariant('int4')).toBe('present');
    expect(stateOfVariant('int8')).toBe('missing');
    expect(stateOfVariant('bf16')).toBe('missing');
    expect(missingDefault?.complete).toBe(false); // the chosen int8 is not there

    const [choseInt4] = await catalog.check(
      modelTargets([manifest], [], { [manifest.id]: { diffusion: 'int4' } }),
    );
    expect(choseInt4?.complete).toBe(true); // bf16 and int8 are missing but nobody chose them
  });

  it('does not let a present variant stand in for the chosen one', async () => {
    const { catalog, files } = setup();
    putOthers(files);
    files.put(at('diffusion_models', 'fake_int8.safetensors'), {
      sizeBytes: 200,
      sha256: '8'.repeat(64),
    });

    const [target] = await catalog.check(
      modelTargets([manifest], [], { [manifest.id]: { diffusion: 'bf16' } }),
    );

    expect(target?.complete).toBe(false);
  });
});
