import { describe, expect, it } from 'vitest';

import { makeFakeGpu, makeFakeMemory } from '../../system/testing/index.ts';
import {
  makeMemoryLlmFiles,
  makeMemoryLlmHashCache,
  makeMemoryLlmOrigins,
  modelHeader,
  projectorHeader,
  sha256OfText,
} from '../testing/index.ts';
import { makeLlmCatalog } from './llm-catalog.ts';

const HOME = 'E:\\MyStudio\\models';
const MIB = 1024 * 1024;

const setup = () => {
  const files = makeMemoryLlmFiles();
  const origins = makeMemoryLlmOrigins();
  const reported = { changes: 0, errors: [] as string[] };
  const catalog = makeLlmCatalog({
    files,
    hashes: makeMemoryLlmHashCache(),
    origins,
    gpu: makeFakeGpu({ name: 'RTX 3080 Ti', totalMb: 12_288, freeMb: 10_000, foreign: [] }),
    memory: makeFakeMemory({ totalMb: 65_536, freeMb: 40_000 }),
    roots: () => [{ path: HOME, readOnly: false }],
    overrides: () => ({}),
    onChange: () => {
      reported.changes += 1;
    },
    onError: (_error, path) => reported.errors.push(path),
  });
  files.put(`${HOME}\\llm\\Qwen3.5-4B-Q6_K.gguf`, {
    head: modelHeader({ architecture: 'qwen35', name: 'Qwen3.5 4B', headsKv: 4 }),
    content: 'qwen-q6',
    bytes: 3500 * MIB,
  });
  files.put(`${HOME}\\llm\\mmproj-F16.gguf`, {
    head: projectorHeader(),
    content: 'qwen-proj',
    bytes: 640 * MIB,
  });
  return { catalog, origins, files, reported };
};

describe('the files of the installed LLM catalog (for the Hugging Face catalog)', () => {
  it('lists every file on disk, projectors too, with the hash and the origin repo once known', async () => {
    const { catalog, origins } = setup();
    origins.put({
      sha256: sha256OfText('qwen-q6'),
      repo: 'unsloth/Qwen3.5-4B-GGUF',
      revision: 'e87f176479d0855a907a41277aca2f8ee7a09523',
      path: 'Qwen3.5-4B-Q6_K.gguf',
      role: 'model',
      quant: 'Q6_K',
    });
    // before the background hash: ids and sizes only
    expect(await catalog.files()).toMatchObject([
      { id: 'Qwen3.5-4B-Q6_K.gguf', bytes: 3500 * MIB },
      { id: 'mmproj-F16.gguf', bytes: 640 * MIB },
    ]);
    await catalog.settled();
    expect(await catalog.files()).toMatchObject([
      {
        id: 'Qwen3.5-4B-Q6_K.gguf',
        bytes: 3500 * MIB,
        sha256: sha256OfText('qwen-q6'),
        repo: 'unsloth/Qwen3.5-4B-GGUF',
        root: { readOnly: false },
      },
      { id: 'mmproj-F16.gguf', bytes: 640 * MIB, sha256: sha256OfText('qwen-proj') },
    ]);
  });
});
