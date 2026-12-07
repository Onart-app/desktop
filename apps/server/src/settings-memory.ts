/**
 * The «Автоматично завантажувати» section of `config.json`: the
 * file's `memory` keys, what they mean in force, the refusal of an idle pair and the write of a change. Pure: the
 * settings store (`settings.ts`) calls it under its one write path, and the boot schema (`config.ts`) takes the file
 * shape and the pair rule from here.

 * Only departures are written. An absent switch means «Вручну» (off), an absent place means `auto`, and an absent idle minute
 * reads as the old `queue.idleFreeMinutes` / `queue.idleStopMinutes` (read, never rewritten): a change back to that value
 * removes the key.

 * A key the section does not know (an earlier build's `groupPlace`) is read past and leaves the file at the next change.
 */
import {
  AppError,
  isRecord,
  LOAD_TYPES,
  loadTypeOfKey,
  MemoryPlacementSchema,
  MemorySettingsPatchSchema,
} from '@onart/contracts';

import type { z } from 'zod';
import type {
  LoadType,
  MemoryPlacement,
  MemorySettings,
  MemorySettingsPatch,
} from '@onart/contracts';

/** The `memory` section as a file may hold it: the settings patch. */
export const MemoryFileSchema = MemorySettingsPatchSchema;
/** The `memory` section as a file may hold it. */
export type MemoryFile = z.input<typeof MemoryFileSchema>;

/** What the memory section reads from a config: its raw `memory` section and the queue, whose idle minutes are its defaults. */
export interface MemoryView {
  memory?: MemoryFile | undefined;
  queue: { idleFreeMinutes: number; idleStopMinutes: number };
}

/** The two idle minutes of the memory section (`null` is «Ніколи»). */
export type IdlePair = Pick<MemorySettings, 'idleToRamMinutes' | 'idleOutMinutes'>;

/** The English line of a refused idle pair (`details.key` names `memory.idleOutMinutes`). */
export const IDLE_PAIR_MESSAGE =
  'memory.idleOutMinutes must not be smaller than memory.idleToRamMinutes';

/** The place a group loads its parts at when the file names none. */
const DEFAULT_WHERE: MemoryPlacement = 'auto';

/** The stored places of the parts that have one of their own (a `null` the patch shape allows reads as none). */
const storedPlaces = (stored: unknown): Record<string, MemoryPlacement> => {
  const entries = isRecord(stored) ? Object.entries(stored) : [];
  return Object.fromEntries(
    entries.flatMap(([key, value]) => {
      const place = MemoryPlacementSchema.safeParse(value);
      return place.success ? [[key, place.data]] : [];
    }),
  );
};

/** The group places the stored section means: an entry the section does not name is `auto`. */
const groupWhereIn = (memory: Record<string, unknown>): Record<LoadType, MemoryPlacement> => {
  const named = storedPlaces(memory.groupWhere);
  return Object.fromEntries(
    LOAD_TYPES.map((type) => [type, named[type] ?? DEFAULT_WHERE]),
  ) as Record<LoadType, MemoryPlacement>;
};

/** The `memory` section in force: a key the file does not name reads as its default (every switch off, the queue's idle minutes). */
export const memorySettingsOf = (view: MemoryView): MemorySettings => {
  const memory = view.memory ?? {};
  return {
    autoLoad: {
      diffusion: memory.autoLoad?.diffusion ?? false,
      llm: memory.autoLoad?.llm ?? false,
      aux: memory.autoLoad?.aux ?? false,
    },
    groupWhere: groupWhereIn(memory),
    places: storedPlaces(memory.places),
    // `null` is «Ніколи», a value the file names on purpose: only an absent key falls back to the queue
    idleToRamMinutes:
      memory.idleToRamMinutes !== undefined ? memory.idleToRamMinutes : view.queue.idleFreeMinutes,
    idleOutMinutes:
      memory.idleOutMinutes !== undefined ? memory.idleOutMinutes : view.queue.idleStopMinutes,
    // an absent ceiling is the PC's whole amount
    ramCapMb: memory.ramCapMb ?? null,
    vramCapMb: memory.vramCapMb ?? null,
  };
};

/** True when the second idle step comes before the first, both set («Ніколи» on either side never conflicts). */
export const idlePairRefused = ({ idleToRamMinutes, idleOutMinutes }: IdlePair): boolean =>
  idleToRamMinutes !== null && idleOutMinutes !== null && idleOutMinutes < idleToRamMinutes;

/**
 * The refusal of a patch that would leave the idle pair refused: judged on the values the change leaves (a key the patch does
 * not name keeps the value in force), `INVALID_INPUT` with `details.key` `memory.idleOutMinutes`. `undefined` when the pair holds.
 */
export const memoryPatchRefusal = (
  patch: MemorySettingsPatch | undefined,
  current: MemorySettings,
): AppError | undefined => {
  const after: IdlePair = {
    idleToRamMinutes:
      patch?.idleToRamMinutes !== undefined ? patch.idleToRamMinutes : current.idleToRamMinutes,
    idleOutMinutes:
      patch?.idleOutMinutes !== undefined ? patch.idleOutMinutes : current.idleOutMinutes,
  };
  return idlePairRefused(after)
    ? new AppError('INVALID_INPUT', IDLE_PAIR_MESSAGE, {
        details: { key: 'memory.idleOutMinutes' },
      })
    : undefined;
};

const IDLE_KEYS = ['idleToRamMinutes', 'idleOutMinutes'] as const;

const CAP_KEYS = ['ramCapMb', 'vramCapMb'] as const;

/** The stored ceilings with the patch on top: a ceiling set to `null` (the whole amount, the default) leaves the file. */
const capsAfter = (
  before: Record<string, unknown>,
  patch: MemorySettingsPatch,
): Record<string, unknown> => {
  const kept: Record<string, unknown> = {};
  for (const key of CAP_KEYS) {
    const value = patch[key] === undefined ? before[key] : patch[key];
    if (typeof value === 'number') {
      kept[key] = value;
    }
  }
  return kept;
};

/** The stored switches with the patch on top: a switch that is on is kept, one that is off is left out (an absent switch is off). */
const switchesAfter = (
  stored: unknown,
  patch: MemorySettingsPatch['autoLoad'],
): Record<string, true> => {
  const before: Record<string, unknown> = isRecord(stored) ? stored : {};
  const after: Record<string, true> = {};
  for (const key of LOAD_TYPES) {
    const on = patch?.[key] ?? before[key];
    if (on === true) {
      after[key] = true;
    }
  }
  return after;
};

/** The stored idle minutes with the patch on top: a minute equal to its absent default is left out. */
const idleAfter = (
  before: Record<string, unknown>,
  patch: MemorySettingsPatch,
  absent: IdlePair,
): Record<string, unknown> => {
  const kept: Record<string, unknown> = {};
  for (const key of IDLE_KEYS) {
    const named = patch[key];
    if (named === undefined) {
      if (before[key] !== undefined) {
        kept[key] = before[key];
      }
    } else if (named !== absent[key]) {
      kept[key] = named;
    }
  }
  return kept;
};

/**
 * The load type of a part's key as the memory table holds it, or `undefined` for a key it does not know. A procedure's parts are
 * `aux` whatever their key's role says, so only the table knows it.
 */
export type PartTypeOf = (key: string) => LoadType | undefined;

/**
 * The stored places with the patch on top: a group the patch names drops its entries first (the parts of that load type; a key
 * the table does not know reads its role's type); then a key set to `null`, or to the place of its group, leaves the table, so only
 * departures stay.
 */
const placesAfter = (
  stored: unknown,
  patch: MemorySettingsPatch,
  groups: Record<LoadType, MemoryPlacement>,
  partTypeOf: PartTypeOf,
): Record<string, MemoryPlacement> => {
  const typeOf = (key: string): LoadType => partTypeOf(key) ?? loadTypeOfKey(key);
  const named = patch.groupWhere ?? {};
  const kept = Object.entries(storedPlaces(stored)).filter(
    ([key]) => named[typeOf(key)] === undefined,
  );
  const after = new Map<string, MemoryPlacement>(kept);
  for (const [key, place] of Object.entries(patch.places ?? {})) {
    if (place === null || place === groups[typeOf(key)]) {
      after.delete(key);
    } else {
      after.set(key, place);
    }
  }
  return Object.fromEntries(after);
};

/**
 * The `memory` section of `config.json` after a change, with the stored keys the patch does not name kept. A switch set to
 * off, a group place equal to the default, a part place equal to its group's and an idle minute equal to what its absence
 * reads as (`absent`, the queue's defaults) are left out; `undefined` when nothing is left, so the key goes. The result is
 * validated by the config's own schema afterwards. `partTypeOf` tells a part's load type, which decides what a group's change clears.
 */
export const memoryFile = (
  stored: unknown,
  patch: MemorySettingsPatch,
  absent: IdlePair,
  partTypeOf: PartTypeOf = () => undefined,
): Record<string, unknown> | undefined => {
  const before: Record<string, unknown> = isRecord(stored) ? stored : {};
  const autoLoad = switchesAfter(before.autoLoad, patch.autoLoad);
  const inForce = groupWhereIn(before);
  const groups = Object.fromEntries(
    LOAD_TYPES.map((type) => [type, patch.groupWhere?.[type] ?? inForce[type]]),
  ) as Record<LoadType, MemoryPlacement>;
  const groupWhere = Object.fromEntries(
    Object.entries(groups).filter(([, place]) => place !== DEFAULT_WHERE),
  );
  const places = placesAfter(before.places, patch, groups, partTypeOf);
  const section: Record<string, unknown> = {
    ...idleAfter(before, patch, absent),
    ...capsAfter(before, patch),
    ...(Object.keys(autoLoad).length > 0 ? { autoLoad } : {}),
    ...(Object.keys(groupWhere).length > 0 ? { groupWhere } : {}),
    ...(Object.keys(places).length > 0 ? { places } : {}),
  };
  return Object.keys(section).length === 0 ? undefined : section;
};
