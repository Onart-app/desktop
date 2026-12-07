import { RoomSchema } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';

import type {
  FixedPlace,
  MemoryPart,
  MemoryPartKey,
  MemoryPlacement,
  ModelMemory,
  Room,
} from '@onart/contracts';

// What a load of a part would meet: the room rule's verdict per place, as the status stamps it (`part.fit`, the server's
// `decideRoom` on its last reading). The window never recomputes room; a missing verdict is unknown, and unknown lets the press go
// to its turn, which judges again.

/** Why a load cannot run: the memory is short, and what to do. The one sentence of every control that would load at «Авто». */
export const noRoomText = (): string => w().web.entities.memory.fit.noRoom;

/** What a fixed place that does not hold the part is called, in one table: a chosen place is never split, so it is an error in its own words. */
export const fixedRefusals = (): Readonly<Record<FixedPlace, string>> => ({
  vram: w().web.entities.memory.fit.vram,
  ram: w().web.entities.memory.fit.ram,
});

/**
 * The words of a refused load whose place was fixed (`room.fixed`): the card for a part that did not fit there, RAM when `no-ram` is
 * the cause; null for «Авто» (the general line stands) and for no room at all.
 */
export function fixedRefusalOf(room: Room | undefined): string | null {
  return room?.fixed === true ? fixedRefusals()[room.note === 'no-ram' ? 'ram' : 'vram'] : null;
}

/** The fixed-place words of a failed job's error (`details.room`, as the studio attaches it to a refused load); null for any other failure. */
export function fixedRefusalOfError(
  error: { details?: Record<string, unknown> | undefined } | undefined,
): string | null {
  const room = RoomSchema.safeParse(error?.details?.room);
  return room.success ? fixedRefusalOf(room.data) : null;
}

/** The place a load without a place takes the part: its own choice (`where`); a part that computes on the CPU lives in RAM. */
function modePlace(part: MemoryPart): MemoryPlacement {
  return part.device === 'cpu' ? 'ram' : part.where;
}

/**
 * The reason a load of `part` to `to` (none: where the part is meant to load) would be refused for room; null when it goes or is not
 * known. An engine part at «Авто» is judged on RAM (the studio moves the others aside for the card, and falls back to RAM); the helper
 * at «Авто» starts on the card, else on the processor, so only both verdicts stop it; a fixed place on its own verdict, strict, and
 * refused in its own words.
 */
export function noRoomReason(
  part: MemoryPart,
  to: MemoryPlacement = modePlace(part),
): string | null {
  if (to === 'auto') {
    const shut = part.fit?.ram === false && (part.role !== 'llm' || !part.fit.vram);
    return shut ? noRoomText() : null;
  }
  return part.fit?.[to] === false ? fixedRefusals()[to] : null;
}

/** The keys of `keys` split by the verdict of a load where each part is meant to go: those that go (or are not known) and those the memory is too short for. */
export function splitByRoom(
  memory: ModelMemory,
  keys: readonly MemoryPartKey[],
): { go: MemoryPartKey[]; short: MemoryPartKey[] } {
  const go: MemoryPartKey[] = [];
  const short: MemoryPartKey[] = [];
  for (const key of keys) {
    const part = memory.parts.find((one) => one.key === key);
    (part !== undefined && noRoomReason(part) !== null ? short : go).push(key);
  }
  return { go, short };
}

/** The reason a start of the helper where it is meant to load would be refused for room; null when it goes, or the helper or the verdict is not known. */
export function helperNoRoomReason(memory: ModelMemory | undefined): string | null {
  const helper = memory?.parts.find((part) => part.role === 'llm');
  return helper === undefined ? null : noRoomReason(helper);
}
