import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeMemory, fakeMemoryPart } from '../../testing/fake-memory.ts';
import { groupsOf, neededKeysOf, pillWord } from './memory-view.ts';

import type { MemoryPart } from '@onart/contracts';

const chosen = fakeMemoryPart({
  key: 'StubUnet:0123456789abcdef',
  role: 'diffusion',
  name: 'Qwen-Image 2.1',
});
/** A model the panel did not choose, with its diffusion part and its encoder. */
const stub: MemoryPart = {
  ...chosen,
  key: 'StubUnet:fedcba9876543210',
  chosen: false,
  name: 'Stub',
  models: ['stub'],
};
const stubEncoder: MemoryPart = {
  ...fakeMemoryPart({
    key: 'TextEnc:1111111111111111',
    role: 'textEncoder',
    name: 'qwen3vl.safetensors',
  }),
  chosen: false,
  models: ['stub'],
};
const held = (part: MemoryPart): MemoryPart => ({ ...part, state: 'loaded', place: 'vram' });

const encoder = fakeMemoryPart({
  key: 'TextEnc:2222222222222222',
  role: 'textEncoder',
  name: 'Кодувальник тексту',
});
const helper = fakeMemoryPart({ key: 'llm', role: 'llm', name: 'gemma-4-12b' });

describe('a model that is not the chosen one', () => {
  it('lists the three types in the user’s order, the chosen parts first and a part no chosen model names after them, loadable when a frame waits', () => {
    const needed = { ...stub, neededBy: 1 };
    const memory = fakeMemory({ parts: [stubEncoder, needed, encoder, helper, chosen] });
    const groups = groupsOf(memory);
    expect(groups.map((group) => [group.title, group.type])).toEqual([
      [w().common.sectionImageModels, 'diffusion'],
      [w().common.sectionAssistant, 'llm'],
      [w().web.entities.memory.view.extraModels, 'aux'],
    ]);
    expect(groups[0]?.parts.map((part) => part.key)).toEqual([chosen.key, needed.key]);
    expect(groups[2]?.parts.map((part) => part.key)).toEqual([encoder.key, stubEncoder.key]);
    expect(neededKeysOf(memory)).toEqual([needed.key]);
    // an empty type is not listed
    expect(groupsOf(fakeMemory({ parts: [chosen] })).map((group) => group.id)).toEqual([
      'diffusion',
    ]);
  });

  it('is named on the pill by its own name when whole, «Частково» when only some of it is held', () => {
    const whole = fakeMemory({ parts: [chosen, held(stub), held(stubEncoder)] });
    expect(pillWord(whole)?.text).toBe('Stub');
    const some = fakeMemory({ parts: [chosen, stub, held(stubEncoder)] });
    const partial = w().web.entities.memory.view.partial;
    expect(pillWord(some)?.text).toBe(partial);
    expect(pillWord(fakeMemory({ parts: [chosen, held(stubEncoder)] }))?.text).toBe(partial);
  });
});
