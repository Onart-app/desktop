import { AppError, PAUSED_REASON } from '@onart/contracts';

import type { MemoryActResult, MemoryCause, MemoryPartKey } from '@onart/contracts';
import type { LoadRequest } from './load-plan.ts';
import type { PartTable } from './part-table.ts';

/**
 * Whether a pause hands an act back on resume: the user's or an agent's, never a job's automatic load, an idle step, the restore
 * after a job or the helper's park (those follow their jobs, and nothing loads by itself).
 */
export const comesBack = (cause: MemoryCause): boolean =>
  cause.kind === 'user' || cause.kind === 'agent';

/**
 * Shows a part that is absent or failed `waiting` under `cause`: an act asked for it and has not queued it yet. An act that only
 * waits takes no room yet: a place left from an old load is no rival at its turn.
 */
export const showWaiting = (table: PartTable, key: MemoryPartKey, cause: MemoryCause): void => {
  const part = table.get(key);
  if (part?.res.state === 'absent' || part?.res.state === 'failed') {
    part.loadTo = undefined;
    table.record(part, { to: 'waiting', place: null, cause });
  }
};

/**
 * The loads a pause took off that come back on resume: the requests of the user's and the agents' acts, each with only the parts
 * the pause took, in the order they come back. The one owner of «held by a pause»: a part of a held act reads `waiting` with the
 * act's cause, and every newer word on the part takes it out of the list before it is judged.
 */
export interface Held {
  /** A pause began (a take-off): until `take`, a load that was overtaken by it is held (`holdOvertaken`). */
  begin(): void;
  /** How many pauses began: a load that reads the GPU before it queues compares it, and notices a pause that came meanwhile. */
  begun(): number;
  /** True from `begin` until `take`: the pause holds. */
  pausing(): boolean;
  /**
   * Puts acts in the list in the order they were asked (`cause.at`); of two acts that name a part, the later-asked keeps it and the
   * other loses it (an act left with no part is gone). Their absent parts read `waiting`.
   */
  add(acts: readonly LoadRequest[]): void;
  /** The pause is released: takes the whole list out (a held load runs at most once, however often the pause is released). */
  take(): LoadRequest[];
  /** True while a held act holds this part. */
  has(key: MemoryPartKey): boolean;
  /**
   * A cancel, an unload or a newer load of these parts: they leave every held act (one left with no part is gone) and read
   * `absent` with `cause`, else with their act's own, unless something else keeps them in flight. True when any was held.
   */
  drop(keys: readonly MemoryPartKey[], cause?: MemoryCause): boolean;
  /** Takes the parts `match` names out of every held act and leaves their rows to the caller (an engine's exit, the studio's stop). */
  forget(match?: (key: MemoryPartKey) => boolean): void;
}

/** When an act was asked: its cause is stamped when the user or an agent asks. */
const askedAt = (act: LoadRequest): number => Date.parse(act.cause.at);

/** Builds the list over the table; `elsewhere` tells whether an act or an item of the lane still has the part in flight. */
export const makeHeld = (table: PartTable, elsewhere: (key: MemoryPartKey) => boolean): Held => {
  let acts: LoadRequest[] = [];
  let pausing = false;
  let begun = 0;
  /** Removes the parts `match` names; answers each with the cause of the act that held it. */
  const remove = (
    match: (key: MemoryPartKey) => boolean,
  ): { readonly key: MemoryPartKey; readonly cause: MemoryCause }[] => {
    const gone: { readonly key: MemoryPartKey; readonly cause: MemoryCause }[] = [];
    acts = acts.flatMap((act) => {
      for (const key of act.keys.filter(match)) {
        gone.push({ key, cause: act.cause });
      }
      const keys = act.keys.filter((key) => !match(key));
      return keys.length > 0 ? [{ ...act, keys }] : [];
    });
    return gone;
  };
  return {
    begin: () => {
      pausing = true;
      begun += 1;
    },
    begun: () => begun,
    pausing: () => pausing,
    add: (added) => {
      for (const act of added) {
        const at = askedAt(act);
        // the later-asked act of a part wins it, as it would with no pause (a tie goes to the one added last)
        const keys = act.keys.filter(
          (key) => !acts.some((held) => held.keys.includes(key) && askedAt(held) > at),
        );
        if (keys.length === 0) {
          continue;
        }
        remove((key) => keys.includes(key));
        const after = acts.findIndex((held) => askedAt(held) > at);
        acts.splice(after < 0 ? acts.length : after, 0, { ...act, keys });
        for (const key of keys) {
          showWaiting(table, key, act.cause);
        }
      }
    },
    take: () => {
      const out = acts;
      acts = [];
      pausing = false;
      return out;
    },
    has: (key) => acts.some((act) => act.keys.includes(key)),
    drop: (keys, cause) => {
      const gone = remove((key) => keys.includes(key));
      for (const { key, cause: own } of gone) {
        const part = table.get(key);
        if (part?.res.state === 'waiting' && !elsewhere(key)) {
          table.record(part, { to: 'absent', place: null, cause: cause ?? own });
        }
      }
      return gone.length > 0;
    },
    forget: (match = () => true) => {
      remove(match);
    },
  };
};

/**
 * A pause took the loads off while this load read the GPU, so nothing of it was queued for that take-off to see. The user's or an
 * agent's is held for the resume and answers `started` (taken, not begun) while the pause lasts; when the resume came meanwhile
 * it answers `undefined` and goes on. An automatic one is refused: its job asks again.
 * @throws {AppError} `CANCELLED` with the reason `paused`, for an automatic load.
 */
export const holdOvertaken = (held: Held, request: LoadRequest): MemoryActResult | undefined => {
  if (!comesBack(request.cause)) {
    throw new AppError('CANCELLED', 'The load was taken off by a pause', {
      details: { reason: PAUSED_REASON },
    });
  }
  if (!held.pausing()) {
    return undefined;
  }
  held.add([request]);
  return { started: [...request.keys], refused: [] };
};
