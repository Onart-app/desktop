import { z } from 'zod';

import { Sha256Schema } from './ids.ts';
import { PATH_REFUSAL_REASONS, PATH_REFUSAL_WHATS } from './path-refusal.ts';
import { TorchBuildSchema } from './system.ts';

/**
 * The steps of an install in order: infra runs them, the SPA labels them and draws «Крок i з n»
 * from their position. `installing.step` stays a free string on the wire (a newer studio may add a step), so a
 * reader must treat an id it does not know as unknown.
 */
export const INSTALL_STEP_IDS = [
  'preflight',
  'resources',
  'checkout',
  'python',
  'venv',
  'lock',
  'packages',
  'model-paths',
  'torch',
  'node-list',
  'record',
] as const;
/** One step of an install. */
export type InstallStepId = (typeof INSTALL_STEP_IDS)[number];

/**
 * What the installer's checks refuse, one entry per problem (`details.problems` of the `INVALID_INPUT` of
 * `environment.install | sync`). The error's own message is English prose for the logs; the SPA
 * reads these. `tool-missing` (also a tool that cannot start) and `tool-old` name uv (`minimum` is the oldest accepted version);
 * `space` is a drive that is short of `needGb` GB (the estimate plus the margin, rounded up); `place` is an
 * engine home or uv cache inside a folder we only read (or, in the repo's own studio, on the system drive); `resources` is
 * a missing engine file of the app; `long` is an engine home (`path`) longer than the deepest path the install writes in it allows
 * (`max` characters, the Windows path limit); `folder` is the folder the engine was to be built in, refused by the studio's folder rules
 * (`path`, the typed `reason` and `what` of a refused folder, and `at`, the folder it lies in or holds, when the rule names one).
 */
export const PreflightProblemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('tool-missing'), tool: z.enum(['uv']) }),
  z.object({
    kind: z.literal('tool-old'),
    tool: z.enum(['uv']),
    minimum: z.string().min(1),
  }),
  z.object({ kind: z.literal('space'), drive: z.string().min(1), needGb: z.number().positive() }),
  z.object({ kind: z.literal('place') }),
  z.object({ kind: z.literal('resources') }),
  z.object({ kind: z.literal('long'), path: z.string().min(1), max: z.number().int().positive() }),
  z.object({
    kind: z.literal('folder'),
    path: z.string().min(1),
    reason: z.enum(PATH_REFUSAL_REASONS),
    what: z.enum(PATH_REFUSAL_WHATS).optional(),
    at: z.string().min(1).optional(),
  }),
]);
/** One thing the installer's checks refuse. */
export type PreflightProblem = z.infer<typeof PreflightProblemSchema>;

/**
 * The typed problems in the `details` of an `INVALID_INPUT` from `environment.install | sync`; an empty list
 * when `details` carries none (an older studio) or something else.
 */
export function preflightProblemsOf(details: unknown): PreflightProblem[] {
  const list: unknown =
    typeof details === 'object' && details !== null && 'problems' in details
      ? details.problems
      : undefined;
  return Array.isArray(list)
    ? list.flatMap((item: unknown) => {
        const parsed = PreflightProblemSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
}

/**
 * Why an install that had started did not finish, as a closed list the window words and an agent reads. `network`: a
 * download did not complete; `disk-full`: the drive ran out of room; `blocked`: the folder cannot be written (rights, a
 * program holding a file); `runtime-missing`: Python's native libraries cannot load because the Microsoft C++ runtime is
 * absent; `foreign-folder`: the engine's folder holds something that is not ours; `engine-load`: the install finished and
 * the engine would not load; `supply`: the engine's sources could not be fetched, or what arrived is not what is pinned; `other`: none of these.
 */
export const INSTALL_FAILURE_KINDS = [
  'network',
  'disk-full',
  'blocked',
  'runtime-missing',
  'foreign-folder',
  'engine-load',
  'supply',
  'other',
] as const;
/** Why an install did not finish. */
export type InstallFailureKind = (typeof INSTALL_FAILURE_KINDS)[number];

/**
 * What the person does about it. `retry`: try again (the cause was passing); `free-space`: make room on the drive;
 * `other-folder`: pick another folder for the engine; `install-tool`: get git or uv; `install-runtime`: get the Microsoft
 * C++ runtime; `reinstall-app`: the app's own engine files are missing.
 */
export const INSTALL_WAYS = [
  'retry',
  'free-space',
  'other-folder',
  'install-tool',
  'install-runtime',
  'reinstall-app',
] as const;
/** What the person does about a failed install. */
export type InstallWay = (typeof INSTALL_WAYS)[number];

const INSTALL_FAILURE_WAYS: Readonly<Record<InstallFailureKind, InstallWay>> = {
  network: 'retry',
  'disk-full': 'free-space',
  blocked: 'other-folder',
  'runtime-missing': 'install-runtime',
  'foreign-folder': 'other-folder',
  'engine-load': 'retry',
  supply: 'retry',
  other: 'retry',
};

/** The way out of a failed install of this kind. */
export const installWayOf = (kind: InstallFailureKind): InstallWay => INSTALL_FAILURE_WAYS[kind];

/** The way out of a refusal by the installer's checks: a tool is installed, a drive freed, another folder picked, the app reinstalled. */
export function preflightWayOf(problem: PreflightProblem): InstallWay {
  switch (problem.kind) {
    case 'tool-missing':
    case 'tool-old':
      return 'install-tool';
    case 'space':
      return 'free-space';
    case 'place':
    case 'long':
    case 'folder':
      return 'other-folder';
    case 'resources':
      return 'reinstall-app';
  }
}

/** A failed install's typed reason with its way out. */
export const InstallFailureSchema = z.object({
  kind: z.enum(INSTALL_FAILURE_KINDS),
  way: z.enum(INSTALL_WAYS),
});
/** A failed install's typed reason with its way out. */
export type InstallFailure = z.infer<typeof InstallFailureSchema>;

/** The typed failure of an install error's `details.why`; undefined when `details` names none (or one this build does not know). */
export function installFailureKindOf(details: unknown): InstallFailureKind | undefined {
  const why: unknown =
    typeof details === 'object' && details !== null && 'why' in details ? details.why : undefined;
  return INSTALL_FAILURE_KINDS.find((kind) => kind === why);
}

/**
 * The bytes an install or an update downloads, of the whole run (never of one step): `done` of `total`, as far as the run knows
 * them. `total` is the sum of the downloads announced so far (the sources' pinned sizes, the files uv announces before it fetches
 * them) and only grows; `done` only grows. `open` names the largest download still running when its size is known, so a long
 * wait reads as work; no byte arrives from inside one file.
 */
export const InstallBytesSchema = z.object({
  done: z.number().nonnegative(),
  total: z.number().nonnegative(),
  open: z.object({ name: z.string().min(1), size: z.number().positive() }).optional(),
});
/** The bytes of a run's downloads, done of total. */
export type InstallBytes = z.infer<typeof InstallBytesSchema>;

/**
 * The steps of llama.cpp's update in order: the app's pinned zips are fetched and checked against their sha256 and size, unpacked
 * beside the folder in use, the unpacked server is asked for its version and its options, and the folders are switched.
 * `updating.step` stays a free string on the wire, as an install's does.
 */
export const LLAMA_UPDATE_STEP_IDS = ['download', 'unpack', 'check', 'switch'] as const;
/** One step of llama.cpp's update. */
export type LlamaUpdateStepId = (typeof LLAMA_UPDATE_STEP_IDS)[number];

/**
 * llama.cpp's `llama-server`, the assistant's engine, as the studio finds it beside ComfyUI, in the states of ComfyUI's own:
 * `not-supplied` while `llama-server.exe` is not there (`pinned`: the build the app ships, which a download brings); `supplied` with the
 * llama.cpp build it prints (`build`, absent while it is not read: a server the studio cannot judge is left as it is, never updated)
 * and whether the app ships a newer one (`update`, with that build as `pinned`); `updating` while the pinned zips are fetched and
 * switched in (the step as an install's, `from` the build in use, `to` the one coming); `failed` when the last run died (the typed
 * reason as an install's, `retry` the call that tries again, `build` the one still in use). Nothing but a failure is stored: the
 * studio reads the file.
 */
export const LlamaEngineSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('not-supplied'), pinned: z.int().positive().optional() }),
  z.object({
    state: z.literal('supplied'),
    build: z.int().positive().optional(),
    update: z.boolean(),
    pinned: z.int().positive().optional(),
  }),
  z.object({
    state: z.literal('updating'),
    /** The step's id, one of {@link LLAMA_UPDATE_STEP_IDS} (a free string: a newer studio may add one). */
    step: z.string().min(1),
    /** 1-based position of the step; 0 for the moment before the first one. */
    index: z.int().nonnegative(),
    total: z.int().nonnegative(),
    /** The latest note of the step (what the unpack supplied), when it has one. */
    note: z.string().optional(),
    /** The bytes of the pinned zips fetched so far, once the download begins. */
    bytes: InstallBytesSchema.optional(),
    from: z.int().positive().optional(),
    to: z.int().positive(),
  }),
  z.object({
    state: z.literal('failed'),
    reason: z.string().min(1),
    step: z.string().min(1).optional(),
    build: z.int().positive().optional(),
    retry: z.enum(['install', 'sync']),
    failure: InstallFailureSchema,
  }),
]);
/** llama.cpp's llama-server as the studio finds it. */
export type LlamaEngine = z.infer<typeof LlamaEngineSchema>;

/**
 * What a download of each engine weighs, in bytes, from the pins the app ships (`comfy`: the sources, Python and the packages of the PC's
 * torch build; `llama`: the pinned zips). A size the pins do not hold for this PC is absent, never a guess.
 */
export const EngineDownloadsSchema = z.object({
  comfy: z.number().positive().optional(),
  llama: z.number().positive().optional(),
});
/** What a download of each engine weighs. */
export type EngineDownloads = z.infer<typeof EngineDownloadsSchema>;

/**
 * What the server adds to every status it answers or publishes: the engine's real folder (where the engine home is on disk,
 * not «типова»), llama.cpp's state ({@link LlamaEngineSchema}) and what each engine's download weighs ({@link EngineDownloadsSchema});
 * the last reading, so an event never wipes it. All are optional so the core's own statuses (which know none) stay valid.
 */
const HOME = {
  home: z.string().min(1).optional(),
  llama: LlamaEngineSchema.optional(),
  download: EngineDownloadsSchema.optional(),
};

/**
 * What an installed engine runs on: the torch build its record names (absent from a studio older than the builds: `cu130`) and
 * `cpu: true` when the install's torch check found no device, so the engine runs on the processor.
 */
const TORCH = {
  build: TorchBuildSchema.optional(),
  cpu: z.literal(true).optional(),
};

/**
 * What an engine update moves, one entry each: `comfyui` the ComfyUI version (its pinned commit), `packages` the
 * Python packages (the lock), `pack` a node pack (the GGUF loaders).
 */
export const ENGINE_PARTS = ['comfyui', 'packages', 'pack'] as const;
/** One part an engine update moves. */
export type EnginePart = (typeof ENGINE_PARTS)[number];

/** What a finished engine update moved: the parts, and the ComfyUI version it started from and ended on. */
export const EngineUpdatedSchema = z.object({
  which: z.array(z.enum(ENGINE_PARTS)).min(1),
  from: z.string().min(1),
  to: z.string().min(1),
});
/** What a finished engine update moved. */
export type EngineUpdated = z.infer<typeof EngineUpdatedSchema>;

/**
 * Where the engine environment stands: ComfyUI's checkout, Python, venv and
 * packages under the engine home. `not-installed` is the first-run wizard's state, also for an engine whose files were
 * deleted by hand; `installing` carries the installer's step; `needs-sync` means what the app pins differs from what the
 * engine runs (`which`: the ComfyUI commit, the lock, a node pack; a sync changes every adapter version, so every
 * frame key, and builds the pinned engine in a folder beside the one in use); `failed` is the last install or sync
 * that died after it started, whatever stands on disk (the next run or a restart forgets it). Every variant may carry
 * `home`, the engine's folder.
 */
export const EnvironmentStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('not-installed'), ...HOME }),
  z.object({
    ...HOME,
    state: z.literal('installing'),
    /** The installer's step id, one of {@link INSTALL_STEP_IDS} (a free string: a newer studio may add one). */
    step: z.string().min(1),
    /** 1-based position of the step; 0 for the moment before the first one. */
    index: z.int().nonnegative(),
    /** How many steps an install has; 0 before the first one. */
    total: z.int().nonnegative(),
    /** The step's heading. */
    label: z.string().min(1),
    /** The latest note of the step (a command, a uv summary line), when it has one. */
    note: z.string().optional(),
    /** uv's latest summary line of the step as a fact (`Installed 93 packages`): the phase and the count. */
    uv: z.object({ phase: z.string().min(1), count: z.int().nonnegative() }).optional(),
    /** The bytes of the whole install's downloads so far; absent until one is announced (and when everything is in uv's cache). */
    bytes: InstallBytesSchema.optional(),
  }),
  z.object({
    ...HOME,
    ...TORCH,
    state: z.literal('installed'),
    /** The ComfyUI tag, e.g. `v0.40.0`. */
    version: z.string().min(1),
    /** sha256 of the installed `requirements.lock` (LF). */
    lock: Sha256Schema,
    /** Set on the status that ends an update (not on a later read): what it moved, and from which ComfyUI version to `version`. */
    updated: EngineUpdatedSchema.optional(),
  }),
  z.object({
    ...HOME,
    ...TORCH,
    state: z.literal('needs-sync'),
    version: z.string().min(1),
    /** sha256 of the installed lock. */
    lock: Sha256Schema,
    /** sha256 of the lock the app ships now for the installed build. */
    shippedLock: Sha256Schema,
    /** What differs from the engine's record: the pinned ComfyUI commit, the lock, a node pack. Absent from an older studio. */
    which: z.array(z.enum(ENGINE_PARTS)).min(1).optional(),
    /** The ComfyUI version the update brings (`version` is the one the engine runs now). */
    to: z.string().min(1).optional(),
  }),
  z.object({
    ...HOME,
    state: z.literal('failed'),
    reason: z.string().min(1),
    /** The step the install died in, when it died in one (a failed engine reload after a good install has none). */
    step: z.string().min(1).optional(),
    /** The ComfyUI version when the install record still stands (a failed sync, a failed reload): the engine on disk is intact. */
    version: z.string().min(1).optional(),
    /** The call that retries it: `sync` when the install record stands, else `install` (a sync of nothing is refused). */
    retry: z.enum(['install', 'sync']).optional(),
    /** The typed reason and its way out; the `reason` above stays the studio's own English line for the logs and the report. */
    failure: InstallFailureSchema.optional(),
  }),
]);
/** Where the engine environment stands. */
export type EnvironmentStatus = z.infer<typeof EnvironmentStatusSchema>;

/**
 * The state to judge whether an engine is there by: a failed run whose install record still stands (a failed sync or reload names
 * the `version` it left in place) left an engine that works, so it reads as `installed`; every other status reads as its own state.
 * The one spelling of the rule, read by the SPA (`engineMissing`) and by the studio when it tells the memory status why there is
 * no engine to start.
 */
export const presenceStateOf = (status: EnvironmentStatus): EnvironmentStatus['state'] =>
  status.state === 'failed' && status.version !== undefined ? 'installed' : status.state;

/** The engines the environment's acts name: ComfyUI (the default) and llama.cpp's llama-server. */
export const ENVIRONMENT_ENGINES = ['comfy', 'llama'] as const;
/** One engine of the engine block. */
export type EnvironmentEngine = (typeof ENVIRONMENT_ENGINES)[number];

/**
 * What `environment.install | sync | cancel` take: the engine they act on, ComfyUI when none is named. For llama.cpp `install`
 * downloads the pinned build when none is there and `sync` brings an older one to the pinned build.
 */
export const EnvironmentActInputSchema = z.strictObject({
  engine: z.enum(ENVIRONMENT_ENGINES).optional(),
});
/** What `environment.install | sync | cancel` take. */
export type EnvironmentActInput = z.input<typeof EnvironmentActInputSchema>;
