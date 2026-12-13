import { VRAM_RESERVE_MB } from '@onart/contracts';

import type { MemoryPartKey, MemoryPlacement, Room } from '@onart/contracts';

/** RAM kept free beyond a part's size before a RAM-resident load is allowed. */
export const RAM_HEADROOM_MB = 2048;

/** What the engine frees on the card beyond a part's size when it loads one: the part's size times this, plus {@link VRAM_RESERVE_MB}. */
const ENGINE_LOAD_FACTOR = 1.1;

/**
 * The VRAM the engine asks to have free before it loads a part of `sizeMb` (size × 1.1 + 1.5 GB). A load is judged on this
 * sum, the engine's own: a lesser figure lets a load through that then pushes a part placed `vram` out of the card.
 */
export const engineLoadMb = (sizeMb: number): number =>
  Math.ceil(sizeMb * ENGINE_LOAD_FACTOR) + VRAM_RESERVE_MB;

/**
 * One of our engine parts as the room sees it: its VRAM now, whether a job uses it, and its placement: only a part
 * placed `auto` (or not placed yet) is stepped to RAM to make room for another; `vram` and `ram` parts are the user's.
 */
export interface RoomPart {
  readonly key: MemoryPartKey;
  readonly name: string;
  readonly vramMb: number;
  /** The part's whole size: what it needs in VRAM when its stage runs (its VRAM now when the size is not known). */
  readonly sizeMb: number;
  readonly inUse: boolean;
  readonly placement: MemoryPlacement | null;
  /** The part computes on the CPU (a text encoder set to the processor): the engine never puts it on the card for a frame. */
  readonly onCpu?: boolean;
}

/**
 * What the room judge reads: the GPU and RAM free now (`null` when unread), our engine parts and the LLM in VRAM,
 * and the names of the other programs on the GPU. The caller takes the figures from one fresh reading.
 */
export interface RoomSnapshot {
  readonly gpu: { readonly totalMb: number; readonly freeMb: number } | null;
  readonly ram: { readonly freeMb: number } | null;
  readonly ours: readonly RoomPart[];
  readonly llm: {
    readonly name: string;
    readonly vramMb: number;
    /** Placed `auto`, with no call running: a frame or a `vram` load may park it. */
    readonly parkable: boolean;
  } | null;
  /**
   * The engine's own VRAM: what its allocator reserves, our held parts included, plus its CUDA context. Other
   * programs' VRAM is what the GPU uses beyond this and the LLM, so the engine's growth during a frame is not theirs.
   */
  readonly engineMb: number;
  /**
   * What the engine's allocator reserves and does not use, in this reading (0 with no answer from the engine): nvidia-smi reads it as
   * used, while the engine counts it as free for a load of its own and empties it when it needs it.
   */
  readonly engineCacheMb: number;
  readonly foreign: readonly string[];
  /**
   * How much more of each memory the studio may take within its ceilings (`memory.vramCapMb`, `memory.ramCapMb`): the ceiling less
   * what the studio holds and has coming; `null` for a memory with no ceiling (the PC's whole amount). Absent: no ceilings.
   */
  readonly capRoom?: { readonly vramMb: number | null; readonly ramMb: number | null } | undefined;
}

/** The studio's room in one memory: what the PC has free, held to what its ceiling leaves. */
const withinCap = (freeMb: number, capMb: number | null | undefined): number =>
  capMb === null || capMb === undefined ? freeMb : Math.min(freeMb, Math.max(0, capMb));

/** The VRAM free for the studio: the card's free VRAM within the studio's VRAM ceiling (0 without a reading). */
const vramFreeMb = (snap: RoomSnapshot): number =>
  snap.gpu === null ? 0 : withinCap(snap.gpu.freeMb, snap.capRoom?.vramMb);

/** The RAM free for the studio: the PC's free RAM within the studio's RAM ceiling (0 without a reading). */
export const ramFreeMb = (snap: RoomSnapshot): number =>
  snap.ram === null ? 0 : withinCap(snap.ram.freeMb, snap.capRoom?.ramMb);

/** The ceilings' room with `mb` more in one memory (a null room has no ceiling and stays). */
const capGrown = (
  capRoom: RoomSnapshot['capRoom'],
  key: 'vramMb' | 'ramMb',
  mb: number,
): RoomSnapshot['capRoom'] =>
  capRoom === undefined
    ? undefined
    : { ...capRoom, [key]: capRoom[key] === null ? null : capRoom[key] + mb };

/** Whether `needMb` of VRAM stays within the studio's VRAM ceiling (always without one): the ceiling's own part of a load's room. */
export const withinVramCap = (snap: RoomSnapshot, needMb: number): boolean =>
  snap.capRoom?.vramMb === null || snap.capRoom?.vramMb === undefined
    ? true
    : needMb <= snap.capRoom.vramMb;

/** The same room with `mb` more RAM free (parts released): the PC's and the ceiling's both grow. */
export const withRamFreed = (snap: RoomSnapshot, mb: number): RoomSnapshot => ({
  ...snap,
  ram: { freeMb: (snap.ram?.freeMb ?? 0) + mb },
  capRoom: capGrown(snap.capRoom, 'ramMb', mb),
});

/** The same room with `mb` more VRAM free (the helper parked): the card's and the ceiling's both grow. */
const withVramFreed = (
  snap: RoomSnapshot,
  gpu: NonNullable<RoomSnapshot['gpu']>,
  mb: number,
): RoomSnapshot => ({
  ...snap,
  gpu: { ...gpu, freeMb: gpu.freeMb + mb },
  capRoom: capGrown(snap.capRoom, 'vramMb', mb),
});

/**
 * The VRAM free for an engine load, as the engine itself counts it: what the card has free within the studio's ceiling, plus its
 * allocator's cache (which the ceiling's room leaves out: the engine's reserve counts as held there).
 */
export const engineFreeMb = (snap: RoomSnapshot): number => vramFreeMb(snap) + snap.engineCacheMb;

/**
 * What a load or a job needs: an engine part placed `vram`, `ram` or `auto`, the LLM on its device, or a job's gate.
 * `inRam` marks a part already held in RAM that is only moved up: it needs no RAM again.
 */
export type RoomRequest =
  | {
      readonly kind: 'engine';
      readonly needMb: number;
      readonly to: MemoryPlacement;
      readonly inRam?: boolean;
      /** The part computes on the CPU: RAM is its one place by what it is, not a choice, so a refusal is not `fixed`. */
      readonly onCpu?: boolean;
    }
  | { readonly kind: 'llm'; readonly needMb: number; readonly device: 'gpu' | 'cpu' }
  | { readonly kind: 'gate'; readonly floorMb: number; readonly workMb: number };

/**
 * The verdict: whether the request goes, the room it was judged on (shown on a refusal), the keys of our engine parts to step
 * to RAM first, largest first (`room`, cause `room`), whether the `auto` LLM is parked too, and for an engine
 * load where it goes (`place`: `vram` when it fits as the placement allows, else RAM).
 */
export interface RoomVerdict {
  readonly go: boolean;
  readonly room: Room;
  readonly offload: readonly MemoryPartKey[];
  readonly parkLlm: boolean;
  readonly place?: 'vram' | 'ram';
}

const NO_STEPS = { offload: [], parkLlm: false } as const;

const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

/** Our VRAM that a load may take back: engine parts that no job uses (ComfyUI moves them to RAM itself). */
const reclaimable = (snap: RoomSnapshot): number =>
  sum(snap.ours.filter((part) => !part.inUse).map((part) => part.vramMb));

/**
 * Our parts that may be stepped to RAM for another load: none uses them and they are not placed `vram`. A part placed `ram` that
 * a job left on the card counts: the step only puts it where it was placed, a moment before the restore would.
 */
const movable = (snap: RoomSnapshot): RoomPart[] =>
  snap.ours.filter((part) => !part.inUse && part.vramMb > 0 && part.placement !== 'vram');

/**
 * Who holds the GPU now: other programs (the rest of the used VRAM), the LLM, and our engine parts. A refusal's room carries it,
 * and so does the status (`gpu.holders`), from the same arithmetic.
 */
export const holdersOf = (snap: RoomSnapshot): Room['holders'] => {
  const ourMb = sum(snap.ours.map((part) => part.vramMb));
  const llmMb = snap.llm?.vramMb ?? 0;
  const othersMb =
    snap.gpu === null ? 0 : Math.max(0, snap.gpu.totalMb - snap.gpu.freeMb - llmMb - snap.engineMb);
  const holders: Room['holders'] = [];
  if (othersMb > 0) {
    holders.push({ who: 'others', mb: othersMb, names: [...snap.foreign] });
  }
  if (snap.llm !== null && llmMb > 0) {
    holders.push({ who: 'llm', mb: llmMb, names: [snap.llm.name] });
  }
  if (ourMb > 0) {
    holders.push({
      who: 'ours',
      mb: ourMb,
      names: snap.ours.filter((part) => part.vramMb > 0).map((part) => part.name),
    });
  }
  return holders;
};

const roomOf = (
  needMb: number,
  freeMb: number,
  snap: RoomSnapshot,
  extra: {
    readonly canOffload?: boolean;
    readonly note?: Room['note'];
    /** The refused load asked for a fixed place (`vram` or `ram`): an explicit error, not a wait. */
    readonly fixed?: boolean;
  } = {},
): Room => ({
  needMb,
  freeMb,
  holders: holdersOf(snap),
  canOffload: extra.canOffload ?? false,
  ...(extra.note === undefined ? {} : { note: extra.note }),
  ...(extra.fixed === true ? { fixed: true } : {}),
});

/** RAM takes a part of `needMb` only with its headroom left free. */
const ramFits = (needMb: number, snap: RoomSnapshot): boolean =>
  snap.ram !== null && ramFreeMb(snap) >= needMb + RAM_HEADROOM_MB;

/**
 * The room of a refusal for lack of RAM: what RAM must have free (the part and its headroom) against what it has, the
 * RAM's own figures and not the VRAM's, so «бракує RAM» reads the numbers it is about.
 */
const noRamRoom = (needMb: number, snap: RoomSnapshot, fixed: boolean): Room =>
  roomOf(needMb + RAM_HEADROOM_MB, ramFreeMb(snap), snap, {
    note: 'no-ram',
    // RAM that was not read says nothing about the place: only waiting can tell
    fixed: fixed && snap.ram !== null,
  });

/**
 * A part to RAM: the RAM rule only. A part already in RAM (`inRam`) asks nothing. `fixed`: the place was asked
 * for (`ram`), so a refusal is an explicit error; the LLM's CPU start is not a place of the user's here.
 */
const toRam = (needMb: number, inRam: boolean, snap: RoomSnapshot, fixed: boolean): RoomVerdict => {
  const go = inRam || ramFits(needMb, snap);
  return {
    go,
    room: go ? roomOf(needMb, ramFreeMb(snap), snap) : noRamRoom(needMb, snap, fixed),
    ...NO_STEPS,
    place: 'ram',
  };
};

/**
 * The steps that make `deficitMb` of VRAM for a load: our `auto` parts no job uses, the largest first, then the
 * `auto` LLM when that is still short — only as much as the deficit needs; never a `vram` or `ram` part and never another
 * program. `freedMb` is what the steps give, the parked LLM included, so a caller sees whether they make the deficit.
 */
const stepsFor = (
  deficitMb: number,
  snap: RoomSnapshot,
): { readonly offload: MemoryPartKey[]; readonly parkLlm: boolean; readonly freedMb: number } => {
  const offload: MemoryPartKey[] = [];
  let freed = 0;
  for (const part of movable(snap).sort((a, b) => b.vramMb - a.vramMb)) {
    if (freed >= deficitMb) {
      break;
    }
    offload.push(part.key);
    freed += part.vramMb;
  }
  const parkLlm = freed < deficitMb && snap.llm?.parkable === true;
  return { offload, parkLlm, freedMb: freed + (parkLlm ? snap.llm.vramMb : 0) };
};

/**
 * An engine part. RAM comes first (a part is built there; the engine cannot evict a held one under RAM
 * pressure). `auto` takes VRAM when it fits or the room it can make (our `auto` parts and the `auto` LLM stepped to RAM) is
 * enough, else it is built in RAM and the others stay as they are: it never refuses for VRAM. A fixed place is only where it
 * says: `vram` goes when it fits or that room makes it fit, else it is refused (`no-vram`); `ram` goes when RAM has the room,
 * else it is refused (`no-ram`). A refusal of a fixed place carries `fixed`: the user chose it, so what needs it fails.
 */
const engineRoom = (
  request: Extract<RoomRequest, { kind: 'engine' }>,
  snap: RoomSnapshot,
): RoomVerdict => {
  const { needMb, to } = request;
  const fixed = to !== 'auto' && request.onCpu !== true;
  if (to === 'ram') {
    return toRam(needMb, request.inRam === true, snap, fixed);
  }
  if (request.inRam !== true && !ramFits(needMb, snap)) {
    return { go: false, room: noRamRoom(needMb, snap, fixed), ...NO_STEPS };
  }
  const totalMb = engineLoadMb(needMb);
  if (snap.gpu === null) {
    // no reading: `vram` still asks the engine, `auto` cannot tell that it fits
    return {
      go: true,
      room: roomOf(totalMb, 0, snap, { note: 'no-reading' }),
      ...NO_STEPS,
      place: to === 'vram' ? 'vram' : 'ram',
    };
  }
  const freeMb = engineFreeMb(snap);
  const room = roomOf(totalMb, freeMb, snap);
  const { freedMb, ...steps } = stepsFor(totalMb - freeMb, snap);
  if (freedMb >= totalMb - freeMb) {
    return { go: true, room, ...steps, place: 'vram' };
  }
  if (to === 'auto') {
    return { go: true, room, ...NO_STEPS, place: 'ram' };
  }
  return {
    go: false,
    room: roomOf(totalMb, freeMb, snap, { note: 'no-vram', fixed }),
    ...NO_STEPS,
  };
};

/**
 * The LLM on the GPU: free room goes; else our `auto` engine parts no job uses step to RAM, the fewest and the largest
 * first; else other programs hold the VRAM and the load is refused. On the CPU it takes RAM only.
 */
const llmRoom = (needMb: number, device: 'gpu' | 'cpu', snap: RoomSnapshot): RoomVerdict => {
  if (device === 'cpu') {
    return toRam(needMb, false, snap, false);
  }
  if (snap.gpu === null) {
    return { go: false, room: roomOf(needMb, 0, snap, { note: 'no-reading' }), ...NO_STEPS };
  }
  const deficitMb = needMb - vramFreeMb(snap);
  if (deficitMb <= 0) {
    return {
      go: true,
      room: roomOf(needMb, vramFreeMb(snap), snap, { canOffload: true }),
      ...NO_STEPS,
    };
  }
  if (sum(movable(snap).map((part) => part.vramMb)) < deficitMb) {
    return { go: false, room: roomOf(needMb, vramFreeMb(snap), snap), ...NO_STEPS };
  }
  return {
    go: true,
    room: roomOf(needMb, vramFreeMb(snap), snap, { canOffload: true }),
    offload: stepsFor(deficitMb, snap).offload,
    parkLlm: false,
  };
};

/**
 * The job's own VRAM that steps aside for its largest part (`loadingOf`): the engine runs one stage at a time (encoder, then
 * diffusion, then VAE) and moves the parts of the other stages to RAM itself, so only the largest of the job's parts stays — the
 * one still to load among them, whose stage the others make room for.
 */
const ownStepAside = (snap: RoomSnapshot): number => {
  const loading = loadingOf(snap);
  const own = snap.ours.filter((part) => part.inUse).map((part) => part.vramMb);
  return loading === undefined ? 0 : sum(own) - loading.part.vramMb;
};

/**
 * Whether the job's largest part is wholly on the card: its load was judged by the engine's count (size × 1.1 + 1.5 GB), so the
 * frame needs only its working room beside it, not the floor a part still to load keeps.
 */
const largestResident = (snap: RoomSnapshot): boolean => {
  const loading = loadingOf(snap);
  return loading !== undefined && loading.part.vramMb > 0 && loading.missingMb === 0;
};

/**
 * A job's gate: its working room free, as the engine counts it (its allocator's cache is room for the frame): `work` beside a
 * largest part already on the card, else `max(floor, work)`. The job's own parts are marked in use by the caller: the largest
 * stays, the rest count as reclaimable with the parts no job uses — else a job whose encoder fills the VRAM waits for room that
 * only it holds. Without a reading a job whose parts are held goes (nothing is read from disk). A lack beyond the helper's VRAM,
 * the one thing left the studio can free, carries `no-fit`: other programs hold it, so waiting alone never ends it and the window
 * says so at once.
 */
const gateRoom = (floorMb: number, workMb: number, snap: RoomSnapshot): RoomVerdict => {
  const needMb = largestResident(snap) ? workMb : Math.max(floorMb, workMb);
  if (snap.gpu === null) {
    return { go: true, room: roomOf(needMb, 0, snap, { note: 'no-reading' }), ...NO_STEPS };
  }
  const freeMb = engineFreeMb(snap);
  const shortMb = needMb - (freeMb + reclaimable(snap) + ownStepAside(snap));
  if (shortMb <= 0) {
    return { go: true, room: roomOf(needMb, freeMb, snap), ...NO_STEPS };
  }
  const noFit = shortMb > (snap.llm?.vramMb ?? 0);
  return {
    go: false,
    room: roomOf(needMb, freeMb, snap, noFit ? { note: 'no-fit' } : {}),
    ...NO_STEPS,
  };
};

/**
 * The job's largest part on the card's side and the part of it that is not on the card yet: the load the engine makes when the
 * frame starts. A part that computes on the CPU is never that load, however large: it stays in RAM through its stage.
 */
const loadingOf = (
  snap: RoomSnapshot,
): { readonly part: RoomPart; readonly missingMb: number } | undefined => {
  const own = snap.ours.filter((part) => part.inUse && part.onCpu !== true);
  const part = own.reduce<RoomPart | undefined>(
    (largest, one) => (largest === undefined || one.sizeMb > largest.sizeMb ? one : largest),
    undefined,
  );
  return part === undefined
    ? undefined
    : { part, missingMb: Math.max(0, part.sizeMb - part.vramMb) };
};

/**
 * The VRAM the frame lacks when its largest part loads: what the engine asks of the card for the part's missing size (size × 1.1 +
 * 1.5 GB) against what is free, its allocator's cache and our `auto` parts no job uses (they step aside). The job's other parts
 * stay as they are on the card: the engine moves one aside only when the load does not fit by its own count, and a load that fits
 * that count still leaves the sampler too little room, so a part of the job already on the card is no free room.
 */
const frameShortMb = (snap: RoomSnapshot): number => {
  const loading = loadingOf(snap);
  if (loading === undefined || loading.missingMb === 0 || snap.gpu === null) {
    return 0;
  }
  const haveMb = engineFreeMb(snap) + sum(movable(snap).map((part) => part.vramMb));
  return Math.max(0, engineLoadMb(loading.missingMb) - haveMb);
};

/**
 * The refusal of a frame whose largest part is fixed to VRAM and cannot fit beside the others: not even the parked helper, our
 * `auto` parts no job uses and the job's other parts not fixed to VRAM (which the engine moves aside) make the room it asks.
 * A fixed place never splits and is never waited for, so the job fails at once; `undefined` when the frame can fit.
 */
export const frameFixedRefusal = (
  snap: RoomSnapshot,
): { readonly name: string; readonly room: Room } | undefined => {
  const loading = loadingOf(snap);
  const shortMb = frameShortMb(snap);
  if (loading?.part.placement !== 'vram' || shortMb === 0) {
    return undefined;
  }
  const helperMb = snap.llm?.parkable === true ? snap.llm.vramMb : 0;
  const asideMb = sum(
    snap.ours
      .filter((part) => part.inUse && part !== loading.part && part.placement !== 'vram')
      .map((part) => part.vramMb),
  );
  if (shortMb <= helperMb + asideMb) {
    return undefined;
  }
  const needMb = engineLoadMb(loading.missingMb);
  return {
    name: loading.part.name,
    room: roomOf(needMb, needMb - shortMb, snap, { note: 'no-vram', fixed: true }),
  };
};

/**
 * Whether the `auto` helper is parked for the frame about to start (cause `room`): the gate is short and parking
 * covers it (the old rule), or the frame's largest part would not fit beside what is on the card (`frameShortMb`, the engine's own
 * count of the load) and the helper's VRAM makes it fit. Never when nothing is gained: the gate still decides only whether the
 * frame waits.
 */
export const shouldParkHelper = (
  ask: { readonly floorMb: number; readonly workMb: number },
  snap: RoomSnapshot,
): boolean => {
  if (snap.llm === null || !snap.llm.parkable || snap.gpu === null) {
    return false;
  }
  const helperMb = snap.llm.vramMb;
  const without: RoomSnapshot = { ...withVramFreed(snap, snap.gpu, helperMb), llm: null };
  if (!gateRoom(ask.floorMb, ask.workMb, without).go) {
    return false; // parking does not let the frame go: the helper stays
  }
  if (!gateRoom(ask.floorMb, ask.workMb, snap).go) {
    return true;
  }
  const shortMb = frameShortMb(snap);
  return shortMb > 0 && shortMb <= helperMb;
};

/**
 * The one room judgement of the studio (pure). Every load, every LLM start and every job's gate asks it; each refusal
 * says who holds the room, so the window can name it.
 */
export const decideRoom = (request: RoomRequest, snap: RoomSnapshot): RoomVerdict => {
  if (request.kind === 'engine') {
    return engineRoom(request, snap);
  }
  if (request.kind === 'llm') {
    return llmRoom(request.needMb, request.device, snap);
  }
  return gateRoom(request.floorMb, request.workMb, snap);
};

/**
 * The offer a submit that will wait carries: the missing parts load when RAM has room for them
 * (`vram`: the studio places them), else none. A RAM-only offer is gone: «Авто» is never refused for VRAM.
 */
export const submitOffer = (
  needMb: number,
  snap: RoomSnapshot,
): { readonly offer: 'vram' | 'ram' | 'none'; readonly room: Room } => {
  const verdict = decideRoom({ kind: 'engine', needMb, to: 'auto' }, snap);
  return { offer: verdict.go ? 'vram' : 'none', room: verdict.room };
};
