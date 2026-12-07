import { loadTypeOf, MemoryPartSchema, ModelMemorySchema } from '@onart/contracts';

import type { MemoryPart, ModelMemory } from '@onart/contracts';

/** The key of the stub model's diffusion part (`<class>:<16 hex>`): the one part the scene's stub holds. */
export const STUB_PART = 'StubUnet:0123456789abcdef';

/** A memory part as `memory.status` lists it, with the defaults of an idle, chosen, not-held part; `over` says what differs. */
export function fakeMemoryPart(
  over: Partial<MemoryPart> & Pick<MemoryPart, 'key' | 'role' | 'name'>,
): MemoryPart {
  return MemoryPartSchema.parse({
    loadType: loadTypeOf(over.role),
    models: ['stub'],
    chosen: true,
    device: 'gpu',
    state: 'absent',
    place: null,
    sizeMb: 6900,
    sizeFrom: 'file',
    vramMb: null,
    ramMb: null,
    ...over,
  });
}

/**
 * A memory status as `memory.status` answers it: a PC with 12 GB of VRAM (6 GB free) and 64 GB of RAM, the parts `over` gives
 * (none by default), no lane, no alert, the three switches off («Вручну»). `over` is the whole part list when given.
 */
export function fakeMemory(over: Partial<ModelMemory> = {}): ModelMemory {
  return ModelMemorySchema.parse({
    at: '2026-10-17T10:00:00.000Z',
    fresh: true,
    gpu: { totalMb: 12_288, freeMb: 6000, utilizationPct: 7, onartMb: 0, othersMb: 0, foreign: [] },
    ram: { totalMb: 65_536, freeMb: 23_552 },
    cpuLoadPct: 9,
    engine: { state: 'ready', alert: null },
    parts: [],
    lane: null,
    autoLoad: { diffusion: false, aux: false, llm: false },
    transitions: [],
    ...over,
  });
}
