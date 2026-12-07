import { describe, expect, it } from 'vitest';

import { makeFakeGpu, makeFakeMemory } from '../../system/testing/index.ts';
import {
  makeMemoryLlmFiles,
  makeMemoryLlmHashCache,
  makeMemoryLlmOrigins,
  modelHeader,
  projectorHeader,
} from '../testing/index.ts';
import { makeLlmCatalog } from './llm-catalog.ts';

import type { LlmModelOverrides } from '@onart/contracts';

const HOME = 'E:\\MyStudio\\models';
const DIR = `${HOME}\\llm\\hf\\unsloth\\gemma-4-E4B-it-GGUF`;
const ID = 'hf/unsloth/gemma-4-E4B-it-GGUF/gemma-4-E4B-it-Q4_K_M.gguf';
const MIB = 1024 * 1024;

/** A Gemma quant of 40 layers with two projectors beside it, and `overrides` as the user's own values. */
const catalogWith = (overrides: Record<string, LlmModelOverrides>) => {
  const files = makeMemoryLlmFiles();
  files.put(`${DIR}\\gemma-4-E4B-it-Q4_K_M.gguf`, {
    head: modelHeader({ architecture: 'gemma4', name: 'Gemma 4 E4B', blocks: 40 }),
    content: 'gemma',
    bytes: 5000 * MIB,
  });
  files.put(`${DIR}\\mmproj-F16.gguf`, {
    head: projectorHeader(),
    content: 'f16',
    bytes: 800 * MIB,
  });
  files.put(`${DIR}\\mmproj-Q8_0.gguf`, {
    head: projectorHeader(),
    content: 'q8',
    bytes: 450 * MIB,
  });
  return makeLlmCatalog({
    files,
    hashes: makeMemoryLlmHashCache(),
    origins: makeMemoryLlmOrigins(),
    gpu: makeFakeGpu({ name: 'RTX 3080 Ti', totalMb: 12_288, freeMb: 10_000, foreign: [] }),
    memory: makeFakeMemory({ totalMb: 65_536, freeMb: 40_000 }),
    roots: () => [{ path: HOME, readOnly: false }],
    overrides: () => overrides,
  });
};

describe('the projector and the layers a model is started with', () => {
  it('runs the projector picked by name instead of the studio’s F16, and sizes the memory by the layers on the card', async () => {
    const auto = await catalogWith({}).resolve(ID);
    expect(auto).toMatchObject({
      projectorPath: `${DIR}\\mmproj-F16.gguf`,
      installed: { layers: 40 },
    });

    const picked = await catalogWith({
      [ID]: { projector: 'mmproj-Q8_0.gguf', gpuLayers: 0 },
    }).resolve(ID);
    expect(picked?.projectorPath).toBe(`${DIR}\\mmproj-Q8_0.gguf`);
    // no layer on the card: the projector and the headroom only
    expect(picked?.installed.needMb).toBeLessThan(auto?.installed.needMb ?? 0);
    expect(picked?.installed.needMb).toBeGreaterThan(450);
  });

  it('keeps the studio’s pairing when the picked projector is not on disk', async () => {
    const resolved = await catalogWith({ [ID]: { projector: 'mmproj-F32.gguf' } }).resolve(ID);
    expect(resolved?.projectorPath).toBe(`${DIR}\\mmproj-F16.gguf`);
  });
});
