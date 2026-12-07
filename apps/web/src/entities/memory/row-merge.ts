import type { MemoryPart, MemoryPartKey, ResidencyState } from '@onart/contracts';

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

/**
 * How far a state is from being ready, the least ready first: the row says the state its worst part is in (a failure, then a load on its
 * way, then a part out of memory), «у памʼяті» only when every part is.
 */
const READINESS: Readonly<Record<ResidencyState, number>> = {
  failed: 0,
  loading: 1,
  waiting: 2,
  offloading: 3,
  unloading: 4,
  absent: 5,
  loaded: 6,
};

/** The key two parts share while they are one model's: the role, whether a chosen model names them, and the models. A part with no model (an upscaler, the helper) is its own. */
function modelKeyOf(part: MemoryPart): string | null {
  return part.models.length === 0
    ? null
    : `${part.role}|${String(part.chosen)}|${[...part.models].sort().join(',')}`;
}

/** The sum of the figures that are known; null when none is. */
function sumOf(values: readonly (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length === 0 ? null : known.reduce((total, value) => total + value, 0);
}

/** Where the parts that are in memory sit: the one place they share, else in parts. */
function placeOfAll(parts: readonly MemoryPart[]): MemoryPart['place'] {
  const places = new Set(parts.flatMap((part) => (part.place === null ? [] : [part.place])));
  const [only] = [...places];
  return places.size > 1 ? 'split' : (only ?? null);
}

/** What a load on its way has done: the megabytes of the parts that are in, and of the parts that are loading; null while one of those does not say. */
function loadingOf(parts: readonly MemoryPart[]): MemoryPart['loading'] {
  const first = parts.find((part) => part.loading !== null)?.loading ?? null;
  if (first === null) {
    return null;
  }
  const done = parts.map((part): number | null => {
    if (part.state === 'loaded') {
      return part.sizeMb ?? 0;
    }
    return part.loading === null ? 0 : part.loading.doneMb;
  });
  return { ...first, doneMb: done.some((mb) => mb === null) ? null : sumOf(done) };
}

/** The room verdict the row goes by: a place is open only while it is open for every part. */
function fitOfAll(parts: readonly MemoryPart[]): MemoryPart['fit'] {
  const fits = parts.flatMap((part) => (part.fit === undefined ? [] : [part.fit]));
  return fits.length === 0
    ? undefined
    : {
        vram: fits.every((fit) => fit.vram),
        ram: fits.every((fit) => fit.ram),
      };
}

/** The first value of `key` that some part has (the first part's, else the next one's that says one). */
function firstOf<K extends 'room' | 'cause' | 'idle' | 'error'>(
  parts: readonly MemoryPart[],
  key: K,
): MemoryPart[K] {
  return parts.find((part) => part[key] !== undefined)?.[key];
}

/** The figures of the parts summed: size (an estimate if any is), VRAM, RAM (approximate if any is). */
function figuresOf(parts: readonly MemoryPart[]) {
  return {
    sizeMb: sumOf(parts.map((part) => part.sizeMb)),
    sizeFrom: parts.some((part) => part.sizeFrom === 'estimate')
      ? ('estimate' as const)
      : (parts[0]?.sizeFrom ?? 'file'),
    vramMb: sumOf(parts.map((part) => part.vramMb)),
    ramMb: sumOf(parts.map((part) => part.ramMb)),
    ramApprox: parts.some((part) => part.ramApprox),
  };
}

/**
 * The parts of one model and role read as one part: sizes, VRAM and RAM are summed, the state is the least ready of them, the place is
 * the one they share or «in parts», the files are listed one per line (the tooltip's first lines).
 */
function mergedOf(first: MemoryPart, parts: readonly MemoryPart[]): MemoryPart {
  const worst = [...parts].sort((a, b) => READINESS[a.state] - READINESS[b.state])[0] ?? first;
  const files = parts.flatMap((part) => (part.file === undefined ? [] : [part.file]));
  const held = parts.filter((part) => part.state === 'loaded');
  return {
    ...first,
    ...figuresOf(parts),
    ...(files.length === 0 ? {} : { file: files.join('\n') }),
    device: parts.every((part) => part.device === 'cpu') ? 'cpu' : first.device,
    state: worst.state,
    place: placeOfAll(held.length === 0 ? parts : held),
    loading: loadingOf(parts),
    use: parts.find((part) => part.use !== null)?.use ?? null,
    neededBy: Math.max(...parts.map((part) => part.neededBy)),
    stale: parts.some((part) => part.stale),
    parked: parts.every((part) => part.parked),
    fit: fitOfAll(parts),
    room: firstOf(parts, 'room'),
    cause: worst.cause ?? firstOf(parts, 'cause'),
    idle: firstOf(parts, 'idle'),
    error: worst.error ?? firstOf(parts, 'error'),
  };
}

/**
 * The window's rows of a group's parts: the parts of one model and role are one row, in the place of the first of them. The
 * row's part is read as one (`mergedOf`), its keys are all of theirs.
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
            part: same.length === 1 ? first : mergedOf(first, same),
            keys: same.map((part) => part.key),
            parts: same,
          },
        ];
  });
}
