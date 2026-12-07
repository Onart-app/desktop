import { fakeMemoryPart } from './fake-memory.ts';

import type { MemoryPart } from '@onart/contracts';

/** The diffusion part a memory window's row test reads (the stub's key, a chosen model). */
export const diffusion = fakeMemoryPart({
  key: 'StubUnet:0123456789abcdef',
  role: 'diffusion',
  name: 'Qwen-Image 2.1',
});

/** The text encoder, 8.7 GB. */
export const encoder = fakeMemoryPart({
  key: 'TextEnc:1111111111111111',
  role: 'textEncoder',
  name: 'Кодувальник тексту',
  sizeMb: 8900,
});

/** The helper (the LLM part). */
export const helper = fakeMemoryPart({
  key: 'llm',
  role: 'llm',
  name: 'gemma-4-12b',
  sizeMb: 9300,
});

/** A held part in VRAM. */
export const heldIn = (part: MemoryPart, over: Partial<MemoryPart> = {}): MemoryPart => ({
  ...part,
  state: 'loaded',
  place: 'vram',
  vramMb: part.sizeMb,
  ...over,
});
