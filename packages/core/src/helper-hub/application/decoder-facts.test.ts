import { describe, expect, it } from 'vitest';

import { DECODER_FACTS_KEPT, makeDecoderFacts } from './decoder-facts.ts';

import type { StoredDecoderFact } from './decoder-facts.ts';

/** A store in memory the test reads. */
function memoryStore() {
  const saved: { facts: readonly StoredDecoderFact[] } = { facts: [] };
  return {
    saved,
    load: () => Promise.resolve(saved.facts),
    save: (facts: readonly StoredDecoderFact[]) => {
      saved.facts = facts;
      return Promise.resolve();
    },
  };
}

describe('the facts the engine reported', () => {
  it('survive a restart and stay bounded: the oldest file goes first', async () => {
    const store = memoryStore();
    const facts = await makeDecoderFacts({ store });
    for (let at = 0; at <= DECODER_FACTS_KEPT; at += 1) {
      facts.note(`m${String(at)}.safetensors`, { decoder: 'taesd_decoder', rgb: true, factor: 8 });
    }
    expect(facts.of('m0.safetensors')).toBeUndefined();
    expect(facts.of('M1.SAFETENSORS')).toMatchObject({ decoder: 'taesd_decoder' }); // the key is the base name, case folded
    for (let hop = 0; hop < 10; hop += 1) {
      await Promise.resolve(); // the save behind the notes settles
    }
    const again = await makeDecoderFacts({ store });
    expect(again.of('m1.safetensors')).toBeDefined();
    expect(again.of('m0.safetensors')).toBeUndefined();
    expect(store.saved.facts).toHaveLength(DECODER_FACTS_KEPT);
  });
});
