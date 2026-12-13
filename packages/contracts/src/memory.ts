import { z } from 'zod';

import { DeviceSchema } from './adapter.ts';
import { JobIdSchema, LlmTaskIdSchema, TimestampSchema } from './ids.ts';
import { ModelIdSchema } from './manifest.ts';
import { ENGINE_POSTPROCESS_KINDS } from './postprocess.ts';

// The model memory under the user's hand: what is loaded where, what
// is loading, who holds it, and the three ways to act on it (load, unload, cancel). This file has no import of
// `job.ts` or `system.ts`: `job.ts` imports the room and the part key from here, so a back edge would be a cycle.

/**
 * The role of a memory part: the word its key starts with (`<role>:<16 hex>`), or `llm`. Open: `diffusion`, `textEncoder`, `vae`,
 * `upscaler`, `cutout` and `llm` are the old words, any other comes from a loader's output type (`roleOfOutput`: `controlNet`,
 * `clipVision` …), so a new kind of part needs no list to grow.
 */
export const MemoryRoleSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/);
/** One role of a memory part. */
export type MemoryRole = z.infer<typeof MemoryRoleSchema>;

/** The three types the «Автоматично завантажувати» switches govern: diffusion, the LLM, every other part. */
export const LOAD_TYPES = ['diffusion', 'aux', 'llm'] as const;
/** One type of the «Автоматично завантажувати» switches. */
export type LoadType = (typeof LOAD_TYPES)[number];
/** One type of the «Автоматично завантажувати» switches, as a part carries it. */
export const LoadTypeSchema = z.enum(LOAD_TYPES);

/** The type a part's role belongs to: the diffusion model, the LLM, or an auxiliary part (every other role: encoders, VAE, upscaler, cut-out, a ControlNet …). */
export const loadTypeOf = (role: MemoryRole): LoadType =>
  role === 'diffusion' ? 'diffusion' : role === 'llm' ? 'llm' : 'aux';

/** The type whose switch and place a part follows: the one it carries, or, from a studio older than that field, its role's. */
export const partLoadType = (part: Pick<MemoryPart, 'role' | 'loadType'>): LoadType =>
  part.loadType ?? loadTypeOf(part.role);

/**
 * The type the parts a post-processing procedure names belong to, whatever their loader's role: an upscaler built on a diffusion model
 * (SeedVR2) follows the same switch as a spandrel upscaler, so the diffusion switch stays the generation model's alone.
 */
export const PROCEDURE_LOAD_TYPE: LoadType = 'aux';

/** A fixed place: VRAM or RAM; a part's chosen place is a {@link MemoryPlacementSchema}. */
export const FIXED_PLACES = ['vram', 'ram'] as const;
/** The fixed place of a part. */
export const FixedPlaceSchema = z.enum(FIXED_PLACES);
/** The fixed place of a part. */
export type FixedPlace = z.infer<typeof FixedPlaceSchema>;

/**
 * The type a part belongs to, from its key alone: `llm` is the helper, else the key starts with the part's role
 * (`<role>:<16 hex>`, derived by infra's `heldGraph`); every role but `diffusion` is an auxiliary part.
 */
export const loadTypeOfKey = (key: string): LoadType => loadTypeOf(key.split(':', 1)[0] ?? '');

/** The role a part's key starts with (`<role>:<16 hex>`); undefined for a key with no role in it (`llm`). */
export const roleOfKey = (key: string): MemoryRole | undefined => {
  const at = key.indexOf(':');
  return at > 0 ? key.slice(0, at) : undefined;
};

/**
 * Where a part stands: `absent` (not in memory), `waiting` (queued for the GPU lane), `loading`, `loaded`,
 * `offloading` / `unloading` (a step to RAM or out), `failed` (its last load or move ended with an error).
 */
export const RESIDENCY_STATES = [
  'absent',
  'waiting',
  'loading',
  'loaded',
  'offloading',
  'unloading',
  'failed',
] as const;
/** One residency state of a part. */
export const ResidencyStateSchema = z.enum(RESIDENCY_STATES);
/** One residency state of a part. */
export type ResidencyState = z.infer<typeof ResidencyStateSchema>;

/** Where a loaded part sits: VRAM, RAM, or split between both (ComfyUI streams what is in RAM, T16). */
export const PLACES = ['vram', 'ram', 'split'] as const;
/** Where a loaded part sits. */
export const MemoryPlaceSchema = z.enum(PLACES);
/** Where a loaded part sits. */
export type MemoryPlace = z.infer<typeof MemoryPlaceSchema>;

/**
 * Where a held part is meant to sit: `vram` and `ram` are kept there (a job may move the part; the studio
 * puts it back after the last job that needs it), `auto` is placed by the studio, which moves it to make room. The LLM: `vram`
 * on the GPU, `ram` on the CPU, `auto` on the GPU and parked when a frame needs its VRAM.
 */
export const MEMORY_PLACEMENTS = ['vram', 'ram', 'auto'] as const;
/** Where a held part is meant to sit. */
export const MemoryPlacementSchema = z.enum(MEMORY_PLACEMENTS);
/** Where a held part is meant to sit. */
export type MemoryPlacement = z.infer<typeof MemoryPlacementSchema>;

/**
 * Why a part changed: a click (`user`), an agent (`agent`, `by` its name), the automatic load of a job or call
 * (`auto`), a job moving it or the engine re-reading it (`job`), the LLM stepping the diffusion model to RAM (`room`),
 * other programs pushing it out (`pressure`), idleness (`idle`), an OOM recovery (`recovery`), the engine or the LLM
 * server exiting (`engine-exit`), the backend starting (`studio`), a settings change (`settings`) or the studio putting a part
 * back on its placement after the jobs that moved it (`restore`), or the first job on another model taking the old
 * model's parts out of memory (`switch`, `by` the new model's name), or a pause taking off a load that had not begun
 * (`pause`: a job's automatic load leaves and reads «Завантажити» again, and comes back with its job on resume; a load the user or an agent asked for is held by the pause, reads `waiting` with its own cause and comes back on resume).
 */
export const MEMORY_CAUSES = [
  'user',
  'agent',
  'auto',
  'job',
  'room',
  'pressure',
  'idle',
  'recovery',
  'engine-exit',
  'studio',
  'settings',
  'restore',
  'switch',
  'pause',
] as const;
/** One cause of a memory change. */
export const MemoryCauseKindSchema = z.enum(MEMORY_CAUSES);
/** One cause of a memory change. */
export type MemoryCauseKind = z.infer<typeof MemoryCauseKindSchema>;

/**
 * The key of one memory part: `llm` for the studio's LLM, else `<class-or-role>:<16 hex>` (the content hash of the
 * part's file and class, derived by infra's `heldGraph`; the same key for a job's graph and the load graph).
 */
export const MemoryPartKeySchema = z.string().regex(/^(llm|[A-Za-z][A-Za-z0-9_]*:[0-9a-f]{16})$/);
/** The key of one memory part. */
export type MemoryPartKey = z.infer<typeof MemoryPartKeySchema>;

/** One cause of a memory change: its kind, who (an agent's name, `job` / `llm` for `auto`), and when. */
export const MemoryCauseSchema = z.object({
  kind: MemoryCauseKindSchema,
  by: z.string().max(80).optional(),
  at: TimestampSchema,
});
/** One cause of a memory change. */
export type MemoryCause = z.infer<typeof MemoryCauseSchema>;

/**
 * Who holds some of the VRAM, and how much: `others` (other programs, `names` their processes), `llm` (the studio's helper) or
 * `ours` (the parts of our engine, `names` their names). A refusal's room and the GPU figures of the status say it the same way.
 */
export const RoomHolderSchema = z.object({
  who: z.enum(['others', 'llm', 'ours']),
  mb: z.int(),
  names: z.array(z.string()).default([]),
});
/** One holder of the VRAM. */
export type RoomHolder = z.infer<typeof RoomHolderSchema>;

/**
 * The room a load needs: what it needs, what is free, who holds the VRAM (`holders`), and whether an LLM load could make the room by stepping our parts to RAM
 * (`canOffload`). `note` says why no room exists at all: `no-ram` (RAM cannot take the part), `no-vram` (a part fixed to VRAM does
 * not fit even with the room that can be made), `no-reading` (no nvidia-smi, so VRAM loads are refused), `no-fit` (a frame's working
 * room that nothing the studio holds can make: other programs hold the rest, or the frame's own model does).
 */
export const RoomSchema = z.object({
  needMb: z.int(),
  freeMb: z.int(),
  holders: z.array(RoomHolderSchema),
  /** An LLM load: our engine parts not in use would make the room by stepping to RAM. */
  canOffload: z.boolean().default(false),
  /**
   * `no-ram`: RAM cannot take the part; `no-vram`: a fixed place on the card cannot; `no-reading`: no nvidia-smi, VRAM loads refused;
   * `no-fit`: a frame's gate is short by more than the studio can free (only other programs closing, or its model moved to RAM, mends it).
   */
  note: z.enum(['no-ram', 'no-vram', 'no-reading', 'no-fit']).optional(),
  /** The refused load asked for a fixed place: an explicit error, so a job that needs the part fails instead of waiting. */
  fixed: z.boolean().optional(),
});
/** The room a load needs. */
export type Room = z.infer<typeof RoomSchema>;

/**
 * The PC's RAM as the OS reports it: whole-machine totals; what the studio's own processes hold is in
 * `ModelMemory.ram`. `freeMb` is the physical memory available to programs. Moved here from `system.ts`
 * so the model memory can name it without a cycle; `system.ts` imports it back.
 */
export const MemoryStatusSchema = z.object({
  totalMb: z.int().nonnegative(),
  freeMb: z.int().nonnegative(),
});
/** The PC's RAM. */
export type MemoryStatus = z.infer<typeof MemoryStatusSchema>;

/** One process of the studio's own and the RAM it holds (its private working set, in MB). */
export const RamProcessSchema = z.object({
  pid: z.int().positive(),
  name: z.string(),
  mb: z.int().nonnegative(),
});
/** One process of the studio's own. */
export type RamProcess = z.infer<typeof RamProcessSchema>;

/** The most processes a status lists in one list (the other programs' RAM, the programs on the card): the status stays bounded. */
export const MEMORY_PROCESS_LIST_MAX = 200;

/**
 * `<data-dir>/run/shell.json`: the shell (Electron's main process) the user's window runs in, by the facts that tell it apart from
 * a later process that reuses the PID. The shell writes it once it is up and `null` at an orderly quit; the server reads it to
 * count the shell's processes as the studio's own RAM.
 */
export const ShellRecordSchema = z.object({
  pid: z.int().positive(),
  facts: z.object({ startedAt: z.iso.datetime(), exePath: z.string().min(1) }),
  recordedAt: z.iso.datetime(),
  /** The dev bundle folder the shell runs from, kept from pruning while the shell lives; absent when packaged. */
  bundleDir: z.string().min(1).optional(),
});
/** The record of the user's shell. */
export type ShellRecord = z.infer<typeof ShellRecordSchema>;

/**
 * Engine lifecycle states the supervisor reports. Moved here from `system.ts`, where the engine
 * at a glance and the model memory both read it.
 */
export const EngineStateSchema = z.enum([
  'stopped',
  'starting',
  'loading',
  'ready',
  'stopping',
  'failed',
]);
/** One engine lifecycle state. */
export type EngineState = z.infer<typeof EngineStateSchema>;

/**
 * Why there is no engine to start: it was never installed (`not-installed`), an install is running (`installing`) or the last
 * install failed (`failed`). The words are the environment's states (`environment.status`), the one source; an installed engine
 * has none.
 */
export const EngineAbsenceSchema = z.enum(['not-installed', 'installing', 'failed']);
/** Why there is no engine to start. */
export type EngineAbsence = z.infer<typeof EngineAbsenceSchema>;

/**
 * Whether a load of a part to each place would be refused for room, judged by the room rule on the last reading (`decideRoom`, the
 * one owner): `vram` is strict, a load fixed to VRAM (it does not cover an engine part's «Авто», which the studio places and may free room
 * for: that is judged on `ram`; the helper's «Авто» starts on the card, else on the processor, so only both stop it), `ram` a load to RAM. `true` means the load goes. The
 * reading is a moment old, so the load's own turn judges again and its refusal still stands.
 */
export const MemoryFitSchema = z.object({ vram: z.boolean(), ram: z.boolean() });
/** The verdict of a load per place. */
export type MemoryFit = z.infer<typeof MemoryFitSchema>;

/**
 * One memory part as the window and the queue show it. `chosen` is false for a part that stays in memory but no
 * chosen model names («Також у памʼяті»). `use` is the job or the LLM task that holds it now (no step: the queue says
 * it). `neededBy` counts the jobs in `waiting_model` that need it. `sizeFrom` is `memory` when the engine measured the
 * size, `file` when it read the file, else `estimate` (shown as «≈»). `room` is the last refused load's room, kept
 * while it lasts; `error` the failure of the last load or move.
 */
export const MemoryPartSchema = z.object({
  key: MemoryPartKeySchema,
  role: MemoryRoleSchema,
  /**
   * The type whose switch and place the part follows: the fact set where the part is built (a procedure's parts are `aux` whatever
   * their loader's role, so a SeedVR2 diffusion loader reads `aux`). A studio older than this field leaves it out, so a client
   * of another version still reads the answer; every reader takes a part's type through `partLoadType`, never its role alone.
   */
  loadType: LoadTypeSchema.optional(),
  /**
   * «Qwen 2.5 VL 7B», «gemma-4-12b», «Remacri 4x». `null` is a name withheld: the part was last used by the other side and
   * this side has not used it since, so its size and role show and its name does not.
   */
  name: z.string().min(1).nullable(),
  /** True when the engine gave the part no file and no class: `name` is then a plain English placeholder the SPA words. */
  unnamed: z.literal(true).optional(),
  /** The file name, for the tooltip. */
  file: z.string().optional(),
  /** The chosen models this part belongs to (a shared encoder lists both). */
  models: z.array(ModelIdSchema).default([]),
  /** False → «Також у памʼяті». */
  chosen: z.boolean(),
  /** A model the engine holds that no load of ours put there → only the mark on the engine panel's line and its tooltip, named by its file. */
  untracked: z.boolean().default(false),
  /** Where it computes (an encoder on CPU lives in RAM only). */
  device: DeviceSchema,
  /** A text encoder only: the variant in use is marked to load on the CPU, so its place may be the processor. */
  cpuAllowed: z.boolean().default(false),
  /**
   * With `cpuAllowed`: this part's key while the video card computes it (`key` itself while it does). A key follows the loader's
   * inputs, so an encoder on the processor has another one; its fixed place stays under this one (`memory.places`).
   */
  gpuKey: MemoryPartKeySchema.optional(),
  state: ResidencyStateSchema,
  /** Null unless loaded, offloading or unloading. */
  place: MemoryPlaceSchema.nullable(),
  sizeMb: z.int().nonnegative().nullable(),
  sizeFrom: z.enum(['memory', 'file', 'estimate']),
  vramMb: z.int().nonnegative().nullable(),
  ramMb: z.int().nonnegative().nullable(),
  /** mmap: the RAM figure is approximate («≈ у RAM»). */
  ramApprox: z.boolean().default(false),
  /** The load in progress: its phase, when it began, the expected seconds and the megabytes done. */
  loading: z
    .object({
      phase: z.enum(['engine', 'disk', 'vram']),
      startedAt: TimestampSchema,
      expectSec: z.int().positive().nullable(),
      doneMb: z.int().nullable(),
    })
    .nullable()
    .default(null),
  /**
   * The job or the LLM task that holds the part now; `null` when none does. `other` is the other side holding it: no id,
   * no LoRA count, only that it is in use (an unload is refused `in-use` as for any use).
   */
  use: z
    .union([
      z.object({ kind: z.literal('job'), jobId: JobIdSchema, loras: z.int().default(0) }),
      z.object({
        kind: z.literal('llm'),
        taskId: LlmTaskIdSchema,
        doing: z.enum(['write', 'read']),
      }),
      z.object({ kind: z.literal('other') }),
    ])
    .nullable()
    .default(null),
  /** Jobs in `waiting_model` that need the part. */
  neededBy: z.int().nonnegative().default(0),
  /** Its type loads by itself when a job asks: the group's switch, not the part's. It says nothing about where. */
  auto: z.boolean().default(false),
  /**
   * Where the part is chosen to load: its own stored place, else its group's (`auto`, `vram` or `ram`); `ram` for a part that
   * computes on the CPU. A preference, independent of the switch: it takes effect at the part's next load.
   */
  where: MemoryPlacementSchema.default('auto'),
  /** Where the part is meant to sit; `null` while it is not held and not parked. */
  placement: MemoryPlacementSchema.nullable().default(null),
  /** LLM only: stopped by the studio to give its VRAM to a frame; the next call starts it again by itself. */
  parked: z.boolean().default(false),
  /** LLM only: its settings changed since it loaded («Перезавантажити»). */
  stale: z.boolean().default(false),
  /** The lasting no-room state of the part's last refused load. */
  room: RoomSchema.optional(),
  /**
   * Whether a load of the part to each place would find room now. Stamped on a part out of memory and on the helper; absent on a
   * part the engine holds (a move of it asks for no room) and whenever the room cannot be judged: a reader then lets the load go to its turn.
   */
  fit: MemoryFitSchema.optional(),
  cause: MemoryCauseSchema.optional(),
  /** When an idle part steps to RAM and when it leaves memory (the idle minutes); absent when no idle timer runs. */
  idle: z
    .object({ toRamAt: TimestampSchema.nullable(), outAt: TimestampSchema.nullable() })
    .optional(),
  /** The failure of the part's last load or move: a code, one line, and an optional note. */
  error: z
    .object({ code: z.string(), message: z.string(), note: z.string().optional() })
    .optional(),
});
/** One memory part. */
export type MemoryPart = z.infer<typeof MemoryPartSchema>;

/** The part's name for a line of text; its key when the name is withheld, which names no model. */
export const partName = (part: Pick<MemoryPart, 'name' | 'key'>): string => part.name ?? part.key;

/**
 * The model memory at a glance: `memory.status`'s answer and the data of `memory.changed` (the full status, so a client
 * never merges). `fresh` is false while the reading is an old one (the GPU or the engine did not answer). `gpu` is null
 * when nvidia-smi cannot read; `onartMb` is what our engine holds and `othersMb` what other programs hold, `foreign` the
 * processes, `holders` who holds the VRAM (the shape of a refusal's room). `engine.absent` is why there is no engine to
 * start (not installed, installing, the install failed). `lane` is the load, unload or offload the GPU lane runs now, with the keys it still has (`done` finished).
 * `autoLoad` is the three switches; `false` means «Вручну». `transitions` is the last 20 changes (the ring; the server keeps the bound, an output is never refused for it).
 */
export const ModelMemorySchema = z.object({
  at: TimestampSchema,
  fresh: z.boolean().default(true),
  gpu: z
    .object({
      totalMb: z.int(),
      freeMb: z.int(),
      utilizationPct: z.int().nullable(),
      onartMb: z.int(),
      othersMb: z.int(),
      /**
       * The other programs on the card, biggest first, at most {@link MEMORY_PROCESS_LIST_MAX}. `mb` is the VRAM the program
       * holds: Windows' own counter, else nvidia-smi's `used_memory`; absent when neither gave one. Programs' figures may sum
       * past the card's used total (a counter counts memory committed, some of it not resident): none is derived from another.
       */
      foreign: z
        .array(
          z.object({
            pid: z.int().positive(),
            name: z.string(),
            mb: z.int().nonnegative().optional(),
          }),
        )
        .max(MEMORY_PROCESS_LIST_MAX),
      /** Who holds the VRAM now, in the shape a refusal's room says it (`Room.holders`); a holder with nothing is not listed. */
      holders: z.array(RoomHolderSchema).default([]),
    })
    .nullable(),
  /**
   * The PC's RAM and who holds it: `onartMb` is what the studio's own processes hold (their private working sets, found by our
   * recorded PIDs and their children), `modelsMb` the part of it our models account for (held engine parts' RAM, the LLM on the
   * CPU), `othersMb` the rest of the used memory. `oursFrom` says where `onartMb` comes from: `processes`, or `models`
   * when the process table gave no reading. `holders` names them in the shape of the VRAM's (`others` carries the biggest programs);
   * `processes` lists the studio's own, biggest first.
   */
  ram: MemoryStatusSchema.extend({
    onartMb: z.int().nonnegative().default(0),
    modelsMb: z.int().nonnegative().default(0),
    othersMb: z.int().nonnegative().default(0),
    /** Of `othersMb`, what no program holds in its private set (system pools, cache, drivers, mapped files). */
    unclaimedMb: z.int().nonnegative().default(0),
    oursFrom: z.enum(['processes', 'models']).default('models'),
    holders: z.array(RoomHolderSchema).default([]),
    processes: z.array(RamProcessSchema).default([]),
    /** The other programs' private sets, biggest first, at most {@link MEMORY_PROCESS_LIST_MAX}; empty without a process table. */
    others: z.array(RamProcessSchema).max(MEMORY_PROCESS_LIST_MAX).default([]),
  }).nullable(),
  cpuLoadPct: z.int().min(0).max(100).nullable(),
  engine: z
    .object({
      state: EngineStateSchema,
      /** Why the engine cannot start (derived from the environment's state); `null` while it can, and while it is up. */
      absent: EngineAbsenceSchema.nullable().default(null),
      alert: z
        .object({ by: z.enum(['cuda', 'crash', 'stop']), at: TimestampSchema, waiting: z.int() })
        .nullable(),
    })
    .nullable(),
  parts: z.array(MemoryPartSchema),
  lane: z
    .object({
      kind: z.enum(['load', 'unload', 'offload']),
      keys: z.array(MemoryPartKeySchema),
      done: z.int().nonnegative(),
    })
    .nullable(),
  autoLoad: z.object({ diffusion: z.boolean(), aux: z.boolean(), llm: z.boolean() }),
  transitions: z
    .array(
      z.object({
        key: MemoryPartKeySchema,
        name: z.string(),
        from: ResidencyStateSchema,
        to: ResidencyStateSchema,
        cause: MemoryCauseSchema,
      }),
    )
    .default([]),
});
/** The model memory at a glance. */
export type ModelMemory = z.infer<typeof ModelMemorySchema>;

/**
 * What a load or an unload names: a model (all its parts, or one `role`), one part by its key, the LLM, a post-processing
 * procedure's models, or «every chosen part not held» (`chosen`). Strict: a stray field is refused.
 */
export const MemoryTargetSchema = z.union([
  z.strictObject({ model: ModelIdSchema, role: MemoryRoleSchema.optional() }),
  z.strictObject({ part: MemoryPartKeySchema }),
  z.strictObject({ llm: z.literal(true) }),
  z.strictObject({ postprocess: z.enum(ENGINE_POSTPROCESS_KINDS) }),
  /** «Завантажити все»: every chosen part not held. */
  z.strictObject({ chosen: z.literal(true) }),
]);
/** One target of a load or an unload. */
export type MemoryTarget = z.infer<typeof MemoryTargetSchema>;

/**
 * Input of `memory.status`: the models whose parts the caller wants (at most four); absent, the chosen set of the studio.
 * `peek` is a read that never chooses: the parts of `installed` (every model `models.list` lists) or of the named models, with no
 * cap of four. It leaves the studio's chosen set as it was, so nothing «Завантажити все» loads changes; it excludes `models`.
 */
export const MemoryStatusInputSchema = z
  .strictObject({
    models: z.array(ModelIdSchema).max(4).optional(),
    peek: z.union([z.literal('installed'), z.array(ModelIdSchema).max(256)]).optional(),
  })
  .refine((input) => input.models === undefined || input.peek === undefined, {
    message: '`models` and `peek` exclude each other',
  });
/** Input of `memory.status`. */
export type MemoryStatusInput = z.infer<typeof MemoryStatusInputSchema>;

/**
 * Input of `memory.load`: the targets and their placement `to`. A held part is moved to the new placement; a part
 * already there is a no-op. Without `to` each part follows its group: `auto` in a group at «Автоматично», else
 * the part's fixed place. A `to` is a one-off: it stores nothing.
 */
export const MemoryLoadInputSchema = z.strictObject({
  targets: z.array(MemoryTargetSchema).min(1).max(16),
  to: MemoryPlacementSchema.optional(),
});
/** Input of `memory.load`. */
export type MemoryLoadInput = z.input<typeof MemoryLoadInputSchema>;

/**
 * Input of `memory.unload`: the targets (or `all`), and `to`: `none` (default) out of memory; `ram` is the old «Перемістити в
 * RAM», kept for older clients as `memory.load` with `to: 'ram'`.
 */
export const MemoryUnloadInputSchema = z.strictObject({
  targets: z.union([z.array(MemoryTargetSchema).min(1), z.literal('all')]),
  to: z.enum(['ram', 'none']).default('none'),
});
/** Input of `memory.unload`. */
export type MemoryUnloadInput = z.input<typeof MemoryUnloadInputSchema>;

/** Input of `memory.cancel`: one part's queued or running load, by its key. */
export const MemoryCancelInputSchema = z.strictObject({ key: MemoryPartKeySchema });
/** Input of `memory.cancel`. */
export type MemoryCancelInput = z.infer<typeof MemoryCancelInputSchema>;

/**
 * The answer of `memory.load` and `memory.unload`: the parts the lane took (`started`), and the ones refused with a code
 * (`NO_ROOM` with the room, `IN_USE`, `MODEL_FILES`, `NO_ENGINE`) and one line. While a job holds the lane `started` means
 * taken, not begun: the act waits for its turn after the job and a later refusal is on the part's row.
 */
export const MemoryActResultSchema = z.object({
  started: z.array(MemoryPartKeySchema),
  refused: z.array(
    z.object({
      key: MemoryPartKeySchema,
      code: z.enum(['NO_ROOM', 'IN_USE', 'MODEL_FILES', 'NO_ENGINE']),
      room: RoomSchema.optional(),
      message: z.string(),
    }),
  ),
});
/** The answer of `memory.load` and `memory.unload`. */
export type MemoryActResult = z.infer<typeof MemoryActResultSchema>;

/** The answer of `memory.cancel`: whether a queued or running load of that part was stopped. */
export const MemoryCancelResultSchema = z.object({ cancelled: z.boolean() });
/** The answer of `memory.cancel`. */
export type MemoryCancelResult = z.infer<typeof MemoryCancelResultSchema>;

/**
 * Data of `memory.changed`: the whole status after the change and the one transition it made (`change`, null for a
 * change without a part, such as a new reading of the GPU).
 */
export const MemoryChangedEventSchema = z.object({
  status: ModelMemorySchema,
  change: z
    .object({
      key: MemoryPartKeySchema,
      from: ResidencyStateSchema,
      to: ResidencyStateSchema,
      cause: MemoryCauseSchema,
    })
    .nullable(),
});
/** Data of a `memory.changed` event. */
export type MemoryChangedEvent = z.infer<typeof MemoryChangedEventSchema>;

/** The words of a load refused for want of room: the act's answer, and the error of a wait that followed the part. */
export const noRoomToLoad = (name: string): string => `no room to load ${name}`;

/**
 * The one busy rule: what may be unloaded now. `in-use`: a job or an LLM task holds the part (the
 * action is disabled with that reason). `busy`: the part is being loaded, moved, unloaded, or waits for the lane.
 * A part that jobs queue for is allowed: those jobs go `waiting_model`.
 */
export const canUnload = (
  part: Pick<MemoryPart, 'state' | 'use'>,
): { ok: true } | { ok: false; reason: 'in-use' | 'busy' } => {
  if (part.use !== null) {
    return { ok: false, reason: 'in-use' };
  }
  return part.state === 'loading' ||
    part.state === 'waiting' ||
    part.state === 'offloading' ||
    part.state === 'unloading'
    ? { ok: false, reason: 'busy' }
    : { ok: true };
};
