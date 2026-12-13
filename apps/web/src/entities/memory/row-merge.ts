import { mergeMemoryParts } from '@onart/contracts';

import type { MemoryPart, MemoryPartKey } from '@onart/contracts';

// One row per model and role: a model with two diffusion files (Ideogram's main and «unconditional» networks, both used by every
// frame) is one row, not a double load. The studio keeps a part per key; only the window reads them as one.

/** One row's parts: the part the row reads (the parts' sums) and every key it acts on. */
export interface PartUnit {
  /** The parts read as one: the figures summed, the state the least ready of them; its key is the first part's. */
  part: MemoryPart;
  /** The keys of every part of the row, in the status's order: what a load, an unload, a cancel or a place acts on. */
  keys: MemoryPartKey[];
  /** The parts themselves, in the same order (a place is stored under each one's own key). */
  parts: MemoryPart[];
}

/** The key two parts share while they are one model's: the role, whether a chosen model names them, and the models. A part with no model (an upscaler, the helper) is its own. */
function modelKeyOf(part: MemoryPart): string | null {
  return part.models.length === 0
    ? null
    : `${part.role}|${String(part.chosen)}|${[...part.models].sort().join(',')}`;
}

/**
 * The window's rows of a group's parts: the parts of one model and role are one row, in the place of the first of them. The
 * row's part is read as one (`mergeMemoryParts`), its keys are all of theirs.
 */
export function unitsOf(parts: readonly MemoryPart[]): PartUnit[] {
  const groups = new Map<string, MemoryPart[]>();
  for (const part of parts) {
    const model = modelKeyOf(part);
    const id = model ?? part.key;
    groups.set(id, [...(groups.get(id) ?? []), part]);
  }
  return [...groups.values()].flatMap((same) => {
    const [first] = same;
    return first === undefined
      ? []
      : [
          {
            part: same.length === 1 ? first : mergeMemoryParts(first, same),
            keys: same.map((part) => part.key),
            parts: same,
          },
        ];
  });
}
