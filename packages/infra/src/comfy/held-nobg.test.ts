import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { HELD_LOADERS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeHeldGraph } from './held-graph.ts';

const { heldGraph, partsOf } = makeHeldGraph(HELD_LOADERS);

const graph = JSON.parse(
  readFileSync(join(import.meta.dirname, 'fixtures', 'graph-cutout-nobg.json'), 'utf8'),
) as Record<string, unknown>;

describe('the part of a nobg cut-out', () => {
  it('has the key the engine derives from the same file name, and its node stays in the graph', () => {
    // pinned on the engine's side too (`test_memory.py`, `nobg_key`): the two hash the same class and literal input
    expect(partsOf(graph).map((part) => part.key)).toEqual(['cutout:0e944a16c0b026e9']);
    expect(partsOf(graph)[0]?.file).toBe('hf\\feyninc\\FeyNobg\\model.safetensors');
    expect(heldGraph(graph)).toEqual(graph);
  });
});
