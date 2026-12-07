import { describe, expect, it } from 'vitest';

import { makeFakeGpu, makeFakeMemory } from '../../system/testing/index.ts';
import {
  ggufBytes,
  makeMemoryLlmFiles,
  makeMemoryLlmHashCache,
  makeMemoryLlmOrigins,
  modelHeader,
  modelPairs,
  projectorHeader,
  sha256OfText,
} from '../testing/index.ts';
import { makeLlmCatalog } from './llm-catalog.ts';

import type { LlmModelOverrides } from '@onart/contracts';

const HOME = 'E:\\MyStudio\\models';
const COMFY = 'C:\\ComfyModels';
const ROOTS = [
  { path: HOME, readOnly: false },
  { path: COMFY, readOnly: true },
] as const;
const MIB = 1024 * 1024;

/** The first item of a list the test expects to be filled. */
const only = <T>(list: readonly T[]): T => list[0] ?? expect.unreachable('the list is empty');

const QWEN_HEADER = modelHeader({
  architecture: 'qwen35',
  name: 'Qwen3.5 4B',
  blocks: 32,
  heads: 16,
  headsKv: 4,
  keyLength: 256,
  valueLength: 256,
  fullAttentionInterval: 4,
});

const setup = (
  options: { overrides?: Record<string, LlmModelOverrides>; gpuMb?: number | null } = {},
) => {
  const files = makeMemoryLlmFiles();
  const hashes = makeMemoryLlmHashCache();
  const origins = makeMemoryLlmOrigins();
  const gpu = makeFakeGpu(
    options.gpuMb === null
      ? null
      : { name: 'RTX 3080 Ti', totalMb: options.gpuMb ?? 12_288, freeMb: 10_000, foreign: [] },
  );
  const memory = makeFakeMemory({ totalMb: 65_536, freeMb: 40_000 });
  const changes = { count: 0 };
  const errors: string[] = [];
  const overrides = options.overrides ?? {};
  const catalog = makeLlmCatalog({
    files,
    hashes,
    origins,
    gpu,
    memory,
    roots: () => ROOTS,
    overrides: () => overrides,
    onChange: () => {
      changes.count += 1;
    },
    onError: (_error, path) => errors.push(path),
  });
  return { files, hashes, origins, gpu, memory, catalog, changes, errors, overrides };
};

const putQwenPair = (t: ReturnType<typeof setup>) => {
  t.files.put(`${HOME}\\llm\\Qwen3.5-4B-Q6_K.gguf`, {
    head: QWEN_HEADER,
    content: 'qwen-q6',
    bytes: 3500 * MIB,
  });
  t.files.put(`${HOME}\\llm\\mmproj-F16.gguf`, {
    head: projectorHeader(),
    content: 'qwen-proj',
    bytes: 640 * MIB,
  });
};

describe('the installed LLM catalog', () => {
  it('lists the hand-placed Qwen pair as one vision model with its profile, estimate and fit', async () => {
    const t = setup();
    putQwenPair(t);
    const { models, folder } = await t.catalog.list();
    expect(folder).toBe(`${HOME}\\llm`);
    expect(models).toHaveLength(1);
    const model = only(models);
    expect(model).toMatchObject({
      id: 'Qwen3.5-4B-Q6_K.gguf',
      name: 'Qwen3.5 4B',
      quant: 'Q6_K',
      bytes: 3500 * MIB,
      projector: { name: 'mmproj-F16.gguf', bytes: 640 * MIB },
      vision: true,
      architecture: 'qwen35',
      contextMax: 262_144,
      profile: 'qwen35',
      overrides: {},
      // 3500 + 640 + 256 (8 of 32 layers at 8k) + 512
      needMb: 4908,
      fit: 'full',
      readOnly: false,
    });
    expect(model.recommended).toMatchObject({ context: 8192, topK: 20 });
    expect(model.effective).toEqual(model.recommended);
    expect(model.origin).toBeUndefined();
    expect(model.broken).toBeUndefined();
  });

  it('judges the fit against the GPU, and says unknown with no GPU reading', async () => {
    const small = setup({ gpuMb: 4096 });
    putQwenPair(small);
    // 4908 MiB needs more than 4096 − 1536 but fits the GPU and half the RAM together
    expect((await small.catalog.list()).models[0]?.fit).toBe('partial');

    const none = setup({ gpuMb: 2048 });
    none.files.put(`${HOME}\\llm\\Huge-Q8_0.gguf`, {
      head: modelHeader({ architecture: 'llama' }),
      bytes: 200_000 * MIB,
    });
    expect((await none.catalog.list()).models[0]?.fit).toBe('none');

    const blind = setup({ gpuMb: null });
    putQwenPair(blind);
    expect((await blind.catalog.list()).models[0]?.fit).toBe('unknown');
  });

  it('reads the GPU total once: the first reading that finds a card stays, a missing one is asked again', async () => {
    const t = setup({ gpuMb: null });
    putQwenPair(t);
    let reads = 0;
    const read = t.gpu.read.bind(t.gpu);
    t.gpu.read = () => {
      reads += 1;
      return read();
    };
    expect((await t.catalog.list()).models[0]?.fit).toBe('unknown');
    expect((await t.catalog.list()).models[0]?.fit).toBe('unknown');
    expect(reads).toBe(2);
    t.gpu.reading = { name: 'RTX 3080 Ti', totalMb: 12_288, freeMb: 10_000, foreign: [] };
    expect((await t.catalog.list()).models[0]?.fit).toBe('full');
    await t.catalog.list();
    await t.catalog.resolve('Qwen3.5-4B-Q6_K.gguf');
    expect(reads).toBe(3);
  });

  it('applies the user’s overrides: effective values, and a memory need for the context chosen', async () => {
    const t = setup({
      overrides: {
        'Qwen3.5-4B-Q6_K.gguf': { context: 32_768, topP: 0.5, temperature: 0.2 },
      },
    });
    putQwenPair(t);
    const model = only((await t.catalog.list()).models);
    expect(model.overrides).toEqual({ context: 32_768, topP: 0.5, temperature: 0.2 });
    expect(model.effective).toMatchObject({
      context: 32_768,
      topP: 0.5,
      temperature: 0.2,
      topK: 20,
    });
    expect(model.recommended).toMatchObject({ context: 8192, topP: 0.8, temperature: 0.7 });
    // KV at 32k is 1 GiB: 3500 + 640 + 1024 + 512
    expect(model.needMb).toBe(5676);
  });

  it('takes the name and source from the origin once the background hash matches it', async () => {
    const t = setup();
    putQwenPair(t);
    t.origins.put({
      sha256: sha256OfText('qwen-q6'),
      repo: 'unsloth/Qwen3.5-4B-GGUF',
      revision: 'e87f176479d0855a907a41277aca2f8ee7a09523',
      path: 'Qwen3.5-4B-Q6_K.gguf',
      role: 'model',
      quant: 'Q6_K',
    });
    // the first list answers at once, as a hand-placed file
    const first = (await t.catalog.list()).models[0];
    expect(first?.origin).toBeUndefined();
    await t.catalog.settled();
    expect(t.changes.count).toBeGreaterThan(0);
    const second = (await t.catalog.list()).models[0];
    expect(second).toMatchObject({
      name: 'Qwen3.5-4B',
      origin: {
        repo: 'unsloth/Qwen3.5-4B-GGUF',
        revision: 'e87f176479d0855a907a41277aca2f8ee7a09523',
        url: 'https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/tree/e87f176479d0855a907a41277aca2f8ee7a09523',
      },
    });
  });

  it('keeps an origin that is not curated untested', async () => {
    const t = setup();
    putQwenPair(t);
    t.origins.put({
      sha256: sha256OfText('qwen-q6'),
      repo: 'someone/Else-GGUF',
      revision: 'a'.repeat(40),
      path: 'x.gguf',
      role: 'model',
      quant: 'Q6_K',
    });
    await t.catalog.list();
    await t.catalog.settled();
    expect((await t.catalog.list()).models[0]).toMatchObject({ name: 'Else' });
  });

  it('pairs a downloaded model with the projector its origin recorded, else the F16 of its folder', async () => {
    const t = setup();
    const dir = `${HOME}\\llm\\hf\\unsloth\\gemma-4-E4B-it-GGUF`;
    t.files.put(`${dir}\\gemma-4-E4B-it-Q4_K_M.gguf`, {
      head: modelHeader({ architecture: 'gemma4', name: 'Gemma 4 E4B' }),
      content: 'gemma',
      bytes: 5000 * MIB,
    });
    t.files.put(`${dir}\\mmproj-BF16.gguf`, {
      head: projectorHeader(),
      content: 'bf16',
      bytes: 900 * MIB,
    });
    t.files.put(`${dir}\\mmproj-F16.gguf`, {
      head: projectorHeader(),
      content: 'f16',
      bytes: 800 * MIB,
    });
    const byFolder = (await t.catalog.list()).models[0];
    expect(byFolder).toMatchObject({
      id: 'hf/unsloth/gemma-4-E4B-it-GGUF/gemma-4-E4B-it-Q4_K_M.gguf',
      quant: 'Q4_K_M',
      projector: { name: 'mmproj-F16.gguf' },
      profile: 'gemma4',
    });

    t.origins.put({
      sha256: sha256OfText('gemma'),
      repo: 'unsloth/gemma-4-E4B-it-GGUF',
      revision: 'b'.repeat(40),
      path: 'gemma-4-E4B-it-Q4_K_M.gguf',
      role: 'model',
      quant: 'Q4_K_M',
      pairSha256: sha256OfText('bf16'),
    });
    await t.catalog.settled();
    expect((await t.catalog.list()).models[0]?.projector?.name).toBe('mmproj-BF16.gguf');
  });

  it('shows a model with no projector as text-only, and skips a projector without a vision encoder', async () => {
    const t = setup();
    t.files.put(`${HOME}\\llm\\Text-Q4_K_M.gguf`, { head: modelHeader({ architecture: 'llama' }) });
    t.files.put(`${HOME}\\llm\\mmproj-audio-F16.gguf`, { head: projectorHeader(false) });
    const model = only((await t.catalog.list()).models);
    expect(model).toMatchObject({ vision: false });
    expect(model.projector).toBeUndefined();
  });

  it('lists a file whose header is not a GGUF as broken, and never lists projectors or split parts as models', async () => {
    const t = setup();
    putQwenPair(t);
    t.files.put(`${HOME}\\llm\\Broken-Q4_K_M.gguf`, { head: '<html>not a model</html>' });
    t.files.put(`${HOME}\\llm\\Split-Q4_K_M-00001-of-00002.gguf`, { head: QWEN_HEADER });
    const { models } = await t.catalog.list();
    expect(models.map((model) => model.id).sort()).toEqual([
      'Broken-Q4_K_M.gguf',
      'Qwen3.5-4B-Q6_K.gguf',
    ]);
    expect(models.find((model) => model.id === 'Broken-Q4_K_M.gguf')).toMatchObject({
      broken: true,
      name: 'Broken-Q4_K_M',
    });
  });

  it('lists a split model once, by its first part and the size of all of them, and only when every part is on disk', async () => {
    const t = setup();
    t.files.put(`${HOME}\\llm\\Big-Q4_K_M-00001-of-00002.gguf`, { head: QWEN_HEADER, bytes: 5 });
    expect((await t.catalog.list()).models).toEqual([]);

    t.files.put(`${HOME}\\llm\\Big-Q4_K_M-00002-of-00002.gguf`, { head: QWEN_HEADER, bytes: 7 });
    const { models } = await t.catalog.list();

    expect(models.map((model) => [model.id, model.bytes])).toEqual([
      ['Big-Q4_K_M-00001-of-00002.gguf', 12],
    ]);
    expect((await t.catalog.resolve('Big-Q4_K_M-00001-of-00002.gguf'))?.modelPath).toBe(
      `${HOME}\\llm\\Big-Q4_K_M-00001-of-00002.gguf`,
    );
  });

  it('names a model with no general.name by its file stem', async () => {
    const t = setup();
    t.files.put(`${HOME}\\llm\\Plain-Q4_K_M.gguf`, {
      head: ggufBytes([['general.architecture', { str: 'llama' }]]),
    });
    expect((await t.catalog.list()).models[0]?.name).toBe('Plain-Q4_K_M');
  });

  it('scans read-only roots too, marks their files, and lets the first root win a clash', async () => {
    const t = setup();
    t.files.put(`${COMFY}\\llm\\Shared-Q4_K_M.gguf`, {
      head: modelHeader({ architecture: 'llama', name: 'Comfy copy' }),
    });
    t.files.put(`${HOME}\\llm\\Shared-Q4_K_M.gguf`, {
      head: modelHeader({ architecture: 'llama', name: 'Home copy' }),
    });
    t.files.put(`${COMFY}\\llm\\Only-Q4_K_M.gguf`, {
      head: modelHeader({ architecture: 'llama', name: 'Only' }),
    });
    const { models } = await t.catalog.list();
    expect(models.map((model) => [model.name, model.readOnly])).toEqual([
      ['Home copy', false],
      ['Only', true],
    ]);
  });

  it('has no download folder without a writable root', async () => {
    const t = setup();
    const readOnly = makeLlmCatalog({
      files: t.files,
      hashes: t.hashes,
      origins: t.origins,
      gpu: t.gpu,
      memory: t.memory,
      roots: () => [{ path: COMFY, readOnly: true }],
      overrides: () => ({}),
    });
    expect(await readOnly.list()).toEqual({ models: [] });
  });

  it('reads a header once per size and time, and reads further when 64 KiB was not enough', async () => {
    const t = setup();
    const big = ggufBytes([
      ['general.description', { str: 'x'.repeat(100_000) }],
      ...modelPairs({ architecture: 'qwen35' }),
    ]);
    t.files.put(`${HOME}\\llm\\Big-Q4_K_M.gguf`, { head: big });
    expect((await t.catalog.list()).models[0]).toMatchObject({ architecture: 'qwen35' });
    expect(t.files.headReads).toHaveLength(2);
    await t.catalog.list();
    expect(t.files.headReads).toHaveLength(2);
    t.files.put(`${HOME}\\llm\\Big-Q4_K_M.gguf`, { head: big, mtimeMs: 2000 });
    await t.catalog.list();
    expect(t.files.headReads).toHaveLength(4);
  });

  it('hashes each file once, in the background, and saves the hash', async () => {
    const t = setup();
    putQwenPair(t);
    await t.catalog.list();
    await t.catalog.settled();
    expect(t.files.hashed).toHaveLength(2);
    expect(t.hashes.records[`${HOME}\\llm\\qwen3.5-4b-q6_k.gguf`.toLowerCase()]).toMatchObject({
      sha256: sha256OfText('qwen-q6'),
      sizeBytes: 3500 * MIB,
    });
    await t.catalog.list();
    await t.catalog.settled();
    expect(t.files.hashed).toHaveLength(2);
  });

  it('trusts a saved hash that still fits the size and time, and rehashes a file that changed', async () => {
    const t = setup();
    putQwenPair(t);
    const path = `${HOME}\\llm\\Qwen3.5-4B-Q6_K.gguf`;
    await t.hashes.save({
      [path.toLowerCase()]: {
        sizeBytes: 3500 * MIB,
        mtimeMs: 1000,
        sha256: sha256OfText('qwen-q6'),
      },
    });
    await t.catalog.list();
    await t.catalog.settled();
    // only the projector had no saved hash
    expect(t.files.hashed).toEqual([`${HOME}\\llm\\mmproj-F16.gguf`]);
    t.files.put(path, { head: QWEN_HEADER, content: 'changed', bytes: 3500 * MIB, mtimeMs: 5000 });
    await t.catalog.list();
    await t.catalog.settled();
    expect(t.files.hashed).toContain(path);
  });

  it('does not retry a hash that failed until the file changes', async () => {
    const t = setup();
    const path = `${HOME}\\llm\\Qwen3.5-4B-Q6_K.gguf`;
    t.files.put(path, { head: QWEN_HEADER, bytes: 3500 * MIB });
    t.files.failHash(path);
    await t.catalog.list();
    await t.catalog.settled();
    await t.catalog.list();
    await t.catalog.settled();
    expect(t.files.hashed).toEqual([path]);
    expect(t.errors).toEqual([path]);
    t.files.put(path, { head: QWEN_HEADER, bytes: 3500 * MIB, mtimeMs: 9000 });
    await t.catalog.list();
    await t.catalog.settled();
    expect(t.files.hashed).toEqual([path, path]);
  });

  it('takes a hash handed in by a download without hashing the file', async () => {
    const t = setup();
    putQwenPair(t);
    const path = `${HOME}\\llm\\Qwen3.5-4B-Q6_K.gguf`;
    t.catalog.rememberHash(path, sha256OfText('qwen-q6'));
    t.origins.put({
      sha256: sha256OfText('qwen-q6'),
      repo: 'unsloth/Qwen3.5-4B-GGUF',
      revision: 'c'.repeat(40),
      path: 'x.gguf',
      role: 'model',
      quant: 'Q6_K',
    });
    // the origin matches on the very first list: no hash was computed for the model
    expect((await t.catalog.list()).models[0]?.origin?.repo).toBe('unsloth/Qwen3.5-4B-GGUF');
    await t.catalog.settled();
    expect(t.files.hashed).not.toContain(path);
    expect(t.hashes.records[path.toLowerCase()]?.sha256).toBe(sha256OfText('qwen-q6'));
  });

  it('resolves an id to the files a start needs, and an unknown id to nothing', async () => {
    const t = setup();
    putQwenPair(t);
    const found = await t.catalog.resolve('Qwen3.5-4B-Q6_K.gguf');
    expect(found).toMatchObject({
      modelPath: `${HOME}\\llm\\Qwen3.5-4B-Q6_K.gguf`,
      projectorPath: `${HOME}\\llm\\mmproj-F16.gguf`,
      installed: { id: 'Qwen3.5-4B-Q6_K.gguf', fit: 'full' },
    });
    expect(await t.catalog.resolve('Missing-Q4_K_M.gguf')).toBeUndefined();
  });
});
