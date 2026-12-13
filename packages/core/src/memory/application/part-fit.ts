import { decideRoom, RAM_HEADROOM_MB, ramFreeMb, submitOffer } from '../domain/room.ts';

import type { MemoryFit, MemoryPartKey } from '@onart/contracts';
import type { RoomSnapshot } from '../domain/room.ts';
import type { PartTable, Tracked } from './table-types.ts';

/** The offer a submit that waits is given for the parts of its request not held yet: their sizes, judged on the table's last reading. */
export const offerIn = (
  table: Pick<PartTable, 'get' | 'snapshot'>,
  keys: readonly MemoryPartKey[],
): ReturnType<typeof submitOffer> => {
  const missing = keys
    .map((key) => table.get(key))
    .filter((part) => part !== undefined && part.res.state !== 'loaded');
  const needMb = missing.reduce((total, part) => total + (part?.sizeMb ?? 0), 0);
  return submitOffer(needMb, table.snapshot());
};

// The load verdict of a part per place (`part.fit` of the status): the room rule asked ahead of a press, so a control that cannot
// load says so before it is pressed. The same rule judges the load itself (`load-plan.ts`); the status only reads it.

/**
 * The held engine parts that a load of `part` lacking RAM may release: the least recently used ones of the
 * «Автоматично» types, placed `auto`, that no job uses or needs and the lane does not touch, until `size + headroom` is free.
 * `undefined` when even all of them would not make the room.
 */
export const ramVictims = (
  part: Tracked,
  room: Pick<FitContext, 'parts' | 'needed' | 'busy'>,
  freeMb: number,
): Tracked[] | undefined => {
  const { parts, needed, busy } = room;
  const needMb = (part.sizeMb ?? 0) + RAM_HEADROOM_MB;
  const candidates = parts
    .filter(
      (other) =>
        other.role !== 'llm' &&
        other.key !== part.key &&
        other.auto &&
        other.res.state === 'loaded' &&
        other.use === null &&
        (other.placement === 'auto' || other.placement === null) &&
        !needed.has(other.key) &&
        !busy(other.key) &&
        (other.ramMb ?? 0) > 0,
    )
    .sort((a, b) => a.lastUseMs - b.lastUseMs);
  const chosen: Tracked[] = [];
  let freedMb = 0;
  for (const victim of candidates) {
    if (freeMb + freedMb >= needMb) {
      break;
    }
    chosen.push(victim);
    freedMb += victim.ramMb ?? 0;
  }
  return freeMb + freedMb < needMb ? undefined : chosen;
};

/**
 * What the verdicts read: the room snapshot, the table's parts, the parts jobs need, whether the lane touches a part, and whether the
 * reading is fresh (a stale one gives no verdict).
 */
export interface FitContext {
  readonly snap: RoomSnapshot;
  readonly parts: readonly Tracked[];
  readonly needed: ReadonlySet<MemoryPartKey>;
  readonly busy: (key: MemoryPartKey) => boolean;
  readonly fresh: boolean;
}

/**
 * An engine part that is not in memory, per fixed place: `vram` fits when the card has the room or our `auto` parts and
 * the `auto` helper can step aside to make it; `ram` fits when RAM has it, and an `auto` type may release others for that.
 * «Авто» is never refused for VRAM, so it is judged on `ram` alone.
 */
const engineFit = (part: Tracked, fit: FitContext): MemoryFit => {
  const needMb = part.sizeMb ?? 0;
  const goes = (to: 'vram' | 'ram'): boolean => {
    const verdict = decideRoom({ kind: 'engine', needMb, to }, fit.snap);
    return (
      verdict.go ||
      (part.auto &&
        verdict.room.note === 'no-ram' &&
        ramVictims(part, fit, ramFreeMb(fit.snap)) !== undefined)
    );
  };
  const ram = goes('ram');
  // a part that computes on the CPU lives in RAM whatever place is asked
  return { vram: part.device === 'cpu' ? ram : goes('vram'), ram };
};

/**
 * The helper, out of memory or held (a move or a restart): judged as its start will be at its turn, when the parts a job uses can
 * step aside; a held one's own VRAM counts as free for the restart.
 */
const llmFit = (part: Tracked, fit: FitContext): MemoryFit => {
  const sizeMb = part.sizeMb ?? part.vramMb ?? 0;
  const heldMb = part.res.state === 'loaded' ? (part.vramMb ?? 0) : 0;
  const snap = { ...fit.snap, ours: fit.snap.ours.map((one) => ({ ...one, inUse: false })) };
  return {
    vram: decideRoom({ kind: 'llm', needMb: Math.max(0, sizeMb - heldMb), device: 'gpu' }, snap).go,
    ram: decideRoom({ kind: 'llm', needMb: sizeMb, device: 'cpu' }, snap).go,
  };
};

/** The states of a part a load can be asked of: out of memory, or the helper held. */
const askable = (part: Tracked): boolean =>
  part.res.state === 'absent' ||
  part.res.state === 'failed' ||
  (part.role === 'llm' && part.res.state === 'loaded');

/**
 * Whether a load of `part` to each place would find room now, or `undefined` when nothing can be said: the part is held by the engine
 * (a move asks for no room), on its way, or the reading is not fresh or lacks the memory the rule needs. Undefined lets the press go to
 * its turn, which judges again.
 */
export const fitOf = (part: Tracked, fit: FitContext): MemoryFit | undefined => {
  if (!fit.fresh || !askable(part) || fit.snap.ram === null || fit.snap.gpu === null) {
    return undefined;
  }
  return part.role === 'llm' ? llmFit(part, fit) : engineFit(part, fit);
};
