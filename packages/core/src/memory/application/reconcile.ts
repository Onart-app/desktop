import { roleOfKey } from '@onart/contracts';

import { actCause, attributeCause } from '../domain/causes.ts';
import { llmFailureMessage } from '../domain/llm-failure.ts';

import { heldByKey, mibOf, placeOf } from './part-table.ts';
import type { HeldPart } from './part-table.ts';

import type { Lane } from './lane.ts';
import type { PartTable, Tracked } from './part-table.ts';
import type { LlmReading, LlmServerState } from './ports.ts';
import type { Reading } from './probe.ts';
import type { MemoryCause, MemoryPartKey, MemoryPlace, ResidencyState } from '@onart/contracts';

/** What one reading tells the parts about the changes the studio did not make. */
interface Observation {
  /** When the reading was taken, UTC ISO-8601. */
  readonly at: string;
  /** How much other programs' VRAM grew since the previous reading, in MiB. */
  readonly othersGrowthMb: number;
  /** The parts jobs or queued jobs need now: pressure is not named for them. */
  readonly needed: ReadonlySet<MemoryPartKey>;
  /** The files the engine loaded outside our holds (`untracked`): a re-read of a part's file is cause `job`. */
  readonly rereads: ReadonlySet<string>;
}

/** The residency word and place an LLM state shows. */
const llmTarget = (
  state: LlmServerState,
  vramMb: number | null,
): { readonly to: ResidencyState; readonly place: MemoryPlace | null } => {
  switch (state) {
    case 'stopped':
      return { to: 'absent', place: null };
    case 'waiting':
    case 'starting':
      return { to: 'loading', place: null };
    case 'ready':
      return { to: 'loaded', place: (vramMb ?? 0) > 0 ? 'vram' : 'ram' };
    case 'stopping':
      return { to: 'unloading', place: null };
    default:
      return { to: 'failed', place: null };
  }
};

/**
 * Sets a held part's size from the reading and returns it in MiB. A resting part the engine cannot size (it reports 0,
 * as the cut-out model does) keeps the size of its file.
 */
const readSize = (part: Tracked, observed: HeldPart): number => {
  if (observed.rests === true && observed.sizeBytes === 0 && part.sizeFrom === 'file') {
    return part.sizeMb ?? 0;
  }
  part.sizeMb = mibOf(observed.sizeBytes);
  part.sizeFrom = 'memory';
  return part.sizeMb;
};

/** A held part's figures and its residency, as the reading shows them (a change we did not make is the engine's). */
const observePart = (
  table: PartTable,
  part: Tracked,
  observed: HeldPart | undefined,
  change: Observation,
): void => {
  const prevVram = part.vramMb ?? 0;
  if (observed?.rests === true) {
    part.rests = true;
    part.device = 'cpu';
  }
  // Pressure is named only for a part that no job uses and no queued job needs.
  const growthMb = part.use === null && !change.needed.has(part.key) ? change.othersGrowthMb : 0;
  if (observed === undefined) {
    if (part.res.state === 'loaded') {
      const cause = attributeCause({
        act: undefined,
        vramDropMb: prevVram,
        othersGrowthMb: growthMb,
        at: change.at,
      });
      table.record(part, { to: 'absent', place: null, cause });
    }
    return;
  }
  const vram = mibOf(observed.vramBytes);
  const size = readSize(part, observed);
  part.vramMb = vram;
  // classic loading: what is not in VRAM is in RAM
  const { place, ramMb } = placeOf(size, vram);
  part.ramMb = ramMb;
  part.placement ??= table.whereOf(part); // held by something other than a load of ours (a default-held part): its chosen place places it
  if (part.res.state !== 'loaded') {
    const cause = attributeCause({
      act: undefined,
      vramDropMb: 0,
      othersGrowthMb: 0,
      at: change.at,
    });
    table.record(part, { to: 'loaded', place, cause });
  } else if (part.res.place !== place) {
    const cause = attributeCause({
      act: undefined,
      vramDropMb: prevVram - vram,
      othersGrowthMb: growthMb,
      at: change.at,
    });
    if (cause.kind === 'pressure') {
      table.record(part, { to: 'loaded', place, cause });
    } else {
      part.res = { ...part.res, place };
    }
  }
  markReread(table, part, change);
};

/**
 * The engine loaded a held part's file again outside our holds: the row says so, the part stays held. Only the
 * cause changes, so the ring and the event stay as they are.
 */
const markReread = (table: PartTable, part: Tracked, change: Observation): void => {
  const reread = part.file !== undefined && change.rereads.has(part.file);
  if (reread && part.res.state === 'loaded' && part.res.cause?.kind !== 'job') {
    table.record(part, { to: 'loaded', place: part.res.place, cause: actCause('job', change.at) });
  }
};

/** The engine's parts of this reading: held ones we do not track yet join the table; ours in flight are left alone. */
const observeEngine = (
  table: PartTable,
  lane: Lane,
  reading: Reading,
  change: Observation,
): void => {
  const held = heldByKey(reading);
  for (const observed of held.values()) {
    const role = roleOfKey(observed.key);
    // a part the table knows keeps the type its builder gave it; only a part it has not seen takes its role's
    if (role !== undefined && table.get(observed.key) === undefined) {
      table.upsert({ key: observed.key, role, class: observed.class });
    }
  }
  for (const part of table.all()) {
    if (part.role === 'llm' || lane.inFlight(part.key)) {
      continue;
    }
    observePart(table, part, held.get(part.key), change);
    if (!held.has(part.key) && part.res.state === 'absent') {
      table.forget(part.key);
    }
  }
};

/** A helper started by a call (not by a load of ours), or parked, is placed by its group's mode. */
const placeStarted = (table: PartTable, part: Tracked, to: ResidencyState): void => {
  if (to === 'loaded' || to === 'loading' || part.parked) {
    part.placement ??= table.whereOf(part);
  }
};

/** The LLM's state as the runtime reports it; a change that is not ours to name is the engine's (`job`). */
const observeLlm = (table: PartTable, lane: Lane, llm: LlmReading, at: string): void => {
  const part = table.get('llm') ?? table.upsert({ key: 'llm', role: 'llm', class: 'llm' });
  // A server that names no model (stopped) leaves the part the name the settings chose.
  part.name = llm.name ?? part.name;
  part.stale = llm.stale;
  part.chosen = true;
  part.vramMb = llm.vramMb;
  if (llm.external || lane.inFlight('llm')) {
    return;
  }
  part.parked = llm.parked;
  const target = llmTarget(llm.state, llm.vramMb);
  placeStarted(table, part, target.to);
  if (target.to === part.res.state && target.place === part.res.place) {
    return;
  }
  const cause: MemoryCause =
    llm.cause ?? attributeCause({ act: undefined, vramDropMb: 0, othersGrowthMb: 0, at });
  table.record(part, {
    to: target.to,
    place: target.place,
    cause,
    ...(target.to === 'failed'
      ? { error: { code: 'LLM_FAILED', message: llmFailureMessage(llm.reason, llm.state) } }
      : {}),
  });
};

/**
 * Other programs' VRAM in MiB: the GPU's use less the engine's own VRAM (its reserve and context) and the LLM.
 * `undefined` while the GPU or the engine did not answer, so no growth is read from it.
 */
const othersOf = (table: PartTable, reading: Reading): number | undefined => {
  if (reading.gpu === null || reading.engine === null) {
    return undefined;
  }
  const llmMb = reading.llm?.vramMb ?? 0;
  return Math.max(0, reading.gpu.totalMb - reading.gpu.freeMb - llmMb - table.engineMb());
};

/**
 * Makes the table agree with each reading: the measured figures always, the states only where no act of ours is in
 * flight. Returns the function the probe calls with every reading; it keeps the other programs' last figure. `needed` says
 * which parts a queued job needs now (pressure is not named for them).
 */
export const makeReconciler = (
  table: PartTable,
  lane: Lane,
  needed: () => ReadonlySet<MemoryPartKey>,
): ((reading: Reading) => void) => {
  let previousOthersMb: number | undefined;
  return (reading) => {
    table.setReading(reading);
    const othersMb = othersOf(table, reading);
    const othersGrowthMb =
      othersMb === undefined || previousOthersMb === undefined ? 0 : othersMb - previousOthersMb;
    previousOthersMb = othersMb ?? previousOthersMb;
    if (reading.engine !== null) {
      observeEngine(table, lane, reading, {
        at: reading.at,
        othersGrowthMb,
        needed: needed(),
        rereads: new Set(reading.engine.untracked.map((part) => part.file)),
      });
    }
    if (reading.llm !== null) {
      observeLlm(table, lane, reading.llm, reading.at);
    }
  };
};
