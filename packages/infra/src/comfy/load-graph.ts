import { canonicalJson } from '@onart/contracts';

import type { EnginePlace, PartSpec } from './held-graph.ts';
import type { MemoryPartKey } from '@onart/contracts';

// The three prompts that move held parts: `OnartLoad` puts a part in `_held`, `OnartOffload` moves
// it out of VRAM (it stays held), `OnartRelease` drops it. Each is an API-format graph the engine runs like a job; the
// node classes are ours (`engines/comfy/custom_nodes/onart_ops/memory.py`).

/**
 * One `OnartLoad` per part: the part's key, its loader class and literal inputs (as canonical JSON, which the node calls
 * the loader with), and the place it lands in. Node ids are `1`, `2` … in the order given.
 */
export const loadGraph = (
  parts: readonly PartSpec[],
  place: EnginePlace,
): Record<string, unknown> =>
  Object.fromEntries(
    parts.map((part, index) => [
      String(index + 1),
      {
        class_type: 'OnartLoad',
        inputs: {
          key: part.key,
          class_type: part.class,
          inputs_json: canonicalJson(part.inputs),
          place,
        },
      },
    ]),
  );

/** One `OnartOffload` for the keys: each part's `LoadedModel` leaves VRAM, the part stays held. */
export const offloadGraph = (keys: readonly MemoryPartKey[]): Record<string, unknown> => ({
  '1': { class_type: 'OnartOffload', inputs: { keys_json: canonicalJson(keys) } },
});

/** One `OnartRelease` for the keys: the parts leave `_held` (the engine then drops its cached outputs, see `memory.py`). */
export const releaseGraph = (keys: readonly MemoryPartKey[]): Record<string, unknown> => ({
  '1': { class_type: 'OnartRelease', inputs: { keys_json: canonicalJson(keys) } },
});
