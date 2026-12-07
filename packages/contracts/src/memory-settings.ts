import { z } from 'zod';

import { loadTypeOfKey, MemoryPartKeySchema, MemoryPlacementSchema } from './memory.ts';

import type { LoadType, MemoryPartKey, MemoryPlacement } from './memory.ts';

// The «Локальний рушій» memory section of the settings: whether and where parts load, the idle times and the studio's ceilings.

/** The step of the studio's memory ceilings, in MB (`memory.ramCapMb`, `memory.vramCapMb`): 128 MB. */
export const MEMORY_CAP_STEP_MB = 128;

/** The least RAM the studio may be given, in MB: below it the smallest model cannot run (4 GB). */
export const RAM_CAP_FLOOR_MB = 4096;

/** The least VRAM the studio may be given, in MB (2 GB). */
export const VRAM_CAP_FLOOR_MB = 2048;

/** One ceiling of the studio's memory: a whole number of 128 MB steps from the floor, or `null` for the PC's whole amount. */
const memoryCapSchema = (floorMb: number) =>
  z.int().min(floorMb).multipleOf(MEMORY_CAP_STEP_MB).nullable();

/** The RAM the studio may use, in MB; `null` is all the PC has (the default). */
export const RamCapMbSchema = memoryCapSchema(RAM_CAP_FLOOR_MB);

/** The VRAM the studio may use, in MB; `null` is all the card has (the default). */
export const VramCapMbSchema = memoryCapSchema(VRAM_CAP_FLOOR_MB);

/** The two ceilings as a settings section holds them. */
export const MemoryCapsShape = { ramCapMb: RamCapMbSchema, vramCapMb: VramCapMbSchema };

/** The two ceilings in a patch: a key a change does not name stays. */
export const MemoryCapsPatchShape = {
  ramCapMb: RamCapMbSchema.optional(),
  vramCapMb: VramCapMbSchema.optional(),
};

/**
 * One idle time of the model memory, in minutes: a positive whole number, or `null` for «Ніколи» (the part
 * never steps down or leaves on its own).
 */
export const MemoryIdleMinutesSchema = z.int().min(1).max(1440).nullable();

/**
 * The «Автоматично завантажувати» part of «Застосунок»: two independent settings per type of model (diffusion,
 * the LLM, the auxiliary parts).

 * Whether: `autoLoad` is one switch per type. `true` = «Автоматично»: a job or a call loads the parts of that type it needs by
 * itself. `false` = «Вручну», the default. A switch never loads, unloads or moves anything by itself, and says nothing about where.

 * Where: `groupWhere` is the place of a part of that type with none of its own (default `auto`), `places` the departures per
 * part key: `auto` (VRAM whenever it is or can be made available, else RAM), `vram` or `ram` (loads only there and comes back
 * there). They are a preference: they load and move nothing by themselves and take effect at a part's next load.

 * The two idle times say when a part steps from VRAM to RAM (`idleToRamMinutes`) and when it leaves memory altogether
 * (`idleOutMinutes`); `null` is «Ніколи».

 * The two ceilings are the memory the studio counts as its whole, even when the PC has more free: `ramCapMb` and `vramCapMb`,
 * `null` for all of it (the default). Its room, fit marks, job gate and engines keep within them; nothing unloads when one drops
 * below what is held.
 */
export const MemorySettingsSchema = z.strictObject({
  autoLoad: z.strictObject({ diffusion: z.boolean(), llm: z.boolean(), aux: z.boolean() }),
  groupWhere: z.strictObject({
    diffusion: MemoryPlacementSchema,
    llm: MemoryPlacementSchema,
    aux: MemoryPlacementSchema,
  }),
  places: z.record(MemoryPartKeySchema, MemoryPlacementSchema),
  idleToRamMinutes: MemoryIdleMinutesSchema,
  idleOutMinutes: MemoryIdleMinutesSchema,
  ...MemoryCapsShape,
});
/** The «Автоматично завантажувати» part of «Застосунок». */
export type MemorySettings = z.infer<typeof MemorySettingsSchema>;

/**
 * Where a part is meant to load: its own stored place, else its group's. The group is the part's load type, the fact set where the
 * part is built (a procedure's parts are `aux` whatever their loader's role); a caller that holds none reads it from the key's role.
 * Whether it computes on the CPU is not judged here.
 */
export const placeIn = (
  memory: Pick<MemorySettings, 'places' | 'groupWhere'>,
  key: MemoryPartKey,
  loadType: LoadType = loadTypeOfKey(key),
): MemoryPlacement => memory.places[key] ?? memory.groupWhere[loadType];

/** A change of the «Автоматично завантажувати» part; a missing key stays as it is. */
export const MemorySettingsPatchSchema = z.strictObject({
  autoLoad: z
    .strictObject({
      diffusion: z.boolean().optional(),
      llm: z.boolean().optional(),
      aux: z.boolean().optional(),
    })
    .optional(),
  /** Setting a group's place clears that group's entries of `places` (a pick for the whole group). */
  groupWhere: z
    .strictObject({
      diffusion: MemoryPlacementSchema.optional(),
      llm: MemoryPlacementSchema.optional(),
      aux: MemoryPlacementSchema.optional(),
    })
    .optional(),
  /**
   * Places per part key, merged per key like `models.variants`: a key set to `null` — or to its group's place — leaves the
   * table, so the stored settings hold only departures.
   */
  places: z.record(MemoryPartKeySchema, MemoryPlacementSchema.nullable()).optional(),
  idleToRamMinutes: MemoryIdleMinutesSchema.optional(),
  idleOutMinutes: MemoryIdleMinutesSchema.optional(),
  ...MemoryCapsPatchShape,
});
/** A change of the «Автоматично завантажувати» part. */
export type MemorySettingsPatch = z.input<typeof MemorySettingsPatchSchema>;
