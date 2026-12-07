import { canBeAssistant } from '@onart/contracts';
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

const HOME = 'E:\\MyStudio\\models';
const MIB = 1024 * 1024;

const setup = () => {
  const files = makeMemoryLlmFiles();
  const catalog = makeLlmCatalog({
    files,
    hashes: makeMemoryLlmHashCache(),
    origins: makeMemoryLlmOrigins(),
    gpu: makeFakeGpu({ name: 'RTX 3080 Ti', totalMb: 12_288, freeMb: 10_000, foreign: [] }),
    memory: makeFakeMemory({ totalMb: 65_536, freeMb: 40_000 }),
    roots: () => [{ path: HOME, readOnly: false }],
    overrides: () => ({}),
  });
  const put = (name: string, head: Uint8Array, bytes = MIB): void => {
    files.put(`${HOME}\\llm\\${name}`, { head, bytes });
  };
  return { catalog, put };
};

describe('what the installed catalog reads from the headers', () => {
  it('tells a projector by its header, not its name', async () => {
    const { catalog, put } = setup();
    put('Qwen3.5-4B-Q6_K.gguf', modelHeader({ architecture: 'qwen35' }), 3500 * MIB);
    put('vision-F16.gguf', projectorHeader(), 640 * MIB);
    put('mmproj-notes-Q4_K_M.gguf', modelHeader({ architecture: 'llama' }));
    const { models } = await catalog.list();
    expect(models.map((model) => model.id).sort()).toEqual([
      'Qwen3.5-4B-Q6_K.gguf',
      'mmproj-notes-Q4_K_M.gguf',
    ]);
    expect(models.find((model) => model.id === 'Qwen3.5-4B-Q6_K.gguf')?.projector?.name).toBe(
      'vision-F16.gguf',
    );
    const projectors = (await catalog.files()).filter((file) => file.projector);
    expect(projectors.map((file) => file.id)).toEqual(['vision-F16.gguf']);
  });

  it('lists a model that cannot chat or a newer GGUF with a word, and refuses both as the assistant', async () => {
    const { catalog, put } = setup();
    put('embed-Q8_0.gguf', modelHeader({ architecture: 'qwen3', poolingType: 3 }));
    put('voice-Q8_0.gguf', modelHeader({ architecture: 'qwen3tts' }));
    put('next-Q4_K_M.gguf', modelHeader({ architecture: 'llama' }, { version: 4 }));
    put('Chat-Q4_K_M.gguf', modelHeader({ architecture: 'llama' }));
    const byId = new Map((await catalog.list()).models.map((model) => [model.id, model]));
    expect(byId.get('embed-Q8_0.gguf')).toMatchObject({ notAssistant: 'embedding' });
    expect(byId.get('voice-Q8_0.gguf')).toMatchObject({ notAssistant: 'speech' });
    expect(byId.get('next-Q4_K_M.gguf')).toMatchObject({ needsNewerEngine: true });
    expect(byId.get('next-Q4_K_M.gguf')?.broken).toBeUndefined();
    expect([...byId.values()].filter(canBeAssistant).map((model) => model.id)).toEqual([
      'Chat-Q4_K_M.gguf',
    ]);
  });
});
