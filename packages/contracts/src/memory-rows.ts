import type { MemoryPart, ResidencyState } from './memory.ts';

// One memory row read from several parts: the studio keeps a part per key, as the engine holds them, and a row that stands for
// several (one model's two diffusion files, a helper with its companion file, one file under two keys) reads them as one part.

/**
 * How far a state is from being ready, the least ready first: the row says the state its worst part is in (a failure, then a load on its
 * way, then a part out of memory), in memory only when every part is.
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
 * Several parts read as one row's part, `first`'s key, name and models: sizes, VRAM and RAM are summed, the state is the least ready
 * of them, the place is the one the held parts share or `split`, the files are listed one per line (the tooltip's first lines).
 */
export function mergeMemoryParts(first: MemoryPart, parts: readonly MemoryPart[]): MemoryPart {
  const worst = [...parts].sort((a, b) => READINESS[a.state] - READINESS[b.state])[0] ?? first;
  const files = [...new Set(parts.flatMap((part) => (part.file === undefined ? [] : [part.file])))];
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
