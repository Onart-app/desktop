import { z } from 'zod';

import { KnobValuesSchema, ManifestKnobsSchema } from './knob.ts';
import { ManifestCatalogSchema, catalogRoleKind } from './manifest-catalog.ts';
import { ManifestLorasSchema } from './manifest-loras.ts';
import { ManifestModeSchema } from './manifest-mode.ts';
import { ModelRoleSourcesSchema, ModelVariantSchema, variantFileName } from './manifest-sources.ts';
import { ManifestRemoteSchema, remoteManifestIssues } from './remote-provider.ts';

import type { ManifestImages } from './image-input.ts';
import type { ManifestMode } from './manifest-mode.ts';
import type { ModelRoleSources, ModelVariant, ResolvedFiles } from './manifest-sources.ts';

// A mode's named picture inputs are part of the manifest's contract: every export of image-input.ts.
export * from './image-input.ts';
// The mode schema lives in its own file; the manifest's readers import it from here.
export * from './manifest-mode.ts';

/** An adapter id, e.g. `qwen-image-2.1`: lowercase, digits, `.` and `-`. */
export const ModelIdSchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9][a-z0-9.-]*$/);
/** An adapter id. */
export type ModelId = z.infer<typeof ModelIdSchema>;

/**
 * The engine an adapter targets: an open, non-empty name such as `comfy`
 * or `stub`, so a new engine type plugs in without a contract change. Whether
 * the studio has that engine is checked against the registered engines where the server
 * loads the manifests, not here.
 */
export const EngineKindSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);
/** An engine kind. */
export type EngineKind = z.infer<typeof EngineKindSchema>;

/**
 * The manifest role that names a model's text encoder file (the `sources.textEncoder` key). The model-file listing
 * (`models.files`) sends the roles as the manifest keys them, so the SPA finds the encoder row by this name, never by a literal.
 */
export const TEXT_ENCODER_ROLE = 'textEncoder';

/** A mode name: open, declared by the manifest; `t2i`, `edit`, … are conventions. */
export const ModeNameSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);

/**
 * The conventional name of the mode that edits a picture: its first reference is the base. Only a label
 * and a tie-break between modes that all edit from a base (`baseModeOf`) and the name stored frames carry: what edits is read
 * from the mode's inputs (`editsFromBase`).
 */
export const EDIT_MODE = 'edit';

/** The profiles every manifest has, in the order the panel lists them; an adapter's extras follow. */
export const BUILT_IN_PROFILE_NAMES = ['sketch', 'standard', 'detail'] as const;

/** A profile name: `sketch`, `standard`, `detail` or an adapter extra such as `turbo`. */
export const ProfileNameSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);

/**
 * The largest cfg the engine takes (ComfyUI's KSampler accepts 0..100): the bound of a typed value, above the slider's
 * own range. The manifest's `advanced.cfg` range only shapes the slider.
 */
export const MAX_CFG = 100;

/** A guidance scale (cfg): 0 to {@link MAX_CFG}, never negative; 0 is allowed. */
export const CfgSchema = z.number().min(0).max(MAX_CFG);

/** The most steps the engine's sampler takes (ComfyUI's KSampler accepts 1..10000): the bound of a typed step count, above the slider's range. */
export const MAX_STEPS = 10000;

/**
 * What a model's `advanced` takes for `steps` or `cfg`, given the range its manifest declares (the ONE rule of the request check and of
 * a model's settings page): a range with min = max is fixed and takes just that value; any other range shapes the slider only, and a
 * typed value goes from the engine's floor (1 step, 0 cfg) to its bound ({@link MAX_STEPS}, {@link MAX_CFG}).
 */
export function advancedBounds(
  key: 'steps' | 'cfg',
  range: readonly [number, number, ...number[]],
): { min: number; max: number } {
  const [min, max] = range;
  if (min >= max) {
    return { min, max };
  }
  return key === 'cfg' ? { min: 0, max: MAX_CFG } : { min: 1, max: MAX_STEPS };
}

/** The sampling knobs a quality level sets and a request's `advanced` overrides (request.ts), all optional. */
export const SAMPLING_FIELDS = {
  steps: z.int().positive().optional(),
  cfg: CfgSchema.optional(),
  sampler: z.string().min(1).optional(),
  scheduler: z.string().min(1).optional(),
} as const;

/** A quality level: the long side and steps, and anything else the adapter maps it to. */
export const ManifestProfileSchema = z.strictObject({
  label: z.string().min(1).optional(),
  longSide: z.int().positive(),
  ...SAMPLING_FIELDS,
});
/** A quality level. */
export type ManifestProfile = z.infer<typeof ManifestProfileSchema>;

/** A ratio such as `16:9`, the shape of a string `Aspect` (request.ts). */
export const RATIO = /^[1-9]\d{0,2}:[1-9]\d{0,2}$/;

/** `[min, max]` or `[min, max, step]` for an advanced control. */
const RangeSchema = z
  .union([
    z.tuple([z.number(), z.number()]),
    z.tuple([z.number(), z.number(), z.number().positive()]),
  ])
  .refine((range) => range[0] <= range[1], { message: 'Expected min <= max' });

/** A prefix and/or suffix the dialect adds to the prompt. */
const AffixSchema = z.strictObject({
  prefix: z.string().optional(),
  suffix: z.string().optional(),
});

/**
 * Whether the model may be used commercially: `yes`, `no`, `restricted` (conditions apply), `outputs` (the model's use is
 * non-commercial but the outputs may be sold, the weights not) or `unknown` (the licence text was not found; nobody has checked).
 */
export const LicenseCommercialSchema = z.enum(['yes', 'no', 'restricted', 'outputs', 'unknown']);
/** Whether the model may be used commercially. */
export type LicenseCommercial = z.infer<typeof LicenseCommercialSchema>;

const ManifestShape = z.strictObject({
  id: ModelIdSchema,
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  label: z.string().min(1),
  /**
   * The short name in file names (`red-scarf_qwen21_s201.png`): lowercase
   * letters and digits. Absent: the id without its punctuation (`qwenimage21`).
   */
  short: z
    .string()
    .regex(/^[a-z0-9]{1,16}$/)
    .optional(),
  engine: EngineKindSchema,
  license: z.strictObject({
    name: z.string().min(1),
    commercial: LicenseCommercialSchema,
    note: z.string().optional(),
    url: z.url().optional(),
  }),
  modes: z.record(ModeNameSchema, ManifestModeSchema),
  features: z.strictObject({
    /** `cfg>1`: the negative works only above cfg 1, so it raises cfg. */
    negative: z.union([z.boolean(), z.literal('cfg>1')]),
    /** `prompt`: transparency comes from the dialect's sentence. */
    transparent: z.union([z.literal(false), z.literal('prompt')]),
    seed: z.boolean(),
  }),
  /**
   * The sides a frame may have (`minSide`..`maxSide`, whole pixels), the most pixels it may hold (`maxPixels`, optional) and the
   * engine's own grid, `multipleOf`: the unit the engine
   * draws in. A frame whose size is off the grid is drawn in the smallest grid box that covers it and cut to its exact size on
   * save (`drawBox`), so the grid never reaches a client; `maxSide` is a multiple of it, so a box never passes `maxSide`.
   */
  limits: z
    .strictObject({
      minSide: z.int().positive(),
      maxSide: z.int().positive(),
      multipleOf: z.int().positive(),
      /** The most pixels a frame holds (width × height), where the model's makers state one; absent: the sides alone bound a frame. */
      maxPixels: z.int().positive().optional(),
    })
    .refine((l) => l.minSide <= l.maxSide, { message: 'Expected minSide <= maxSide' })
    .refine(
      (l) =>
        l.maxPixels === undefined ||
        (l.maxPixels >= l.minSide ** 2 && l.maxPixels <= l.maxSide ** 2),
      { message: 'Expected maxPixels within minSide² to maxSide²' },
    )
    .refine((l) => l.maxSide % l.multipleOf === 0, {
      message: 'Expected maxSide to be a multiple of multipleOf',
    })
    .optional(),
  defaults: z.strictObject({
    steps: z.int().positive(),
    cfg: CfgSchema,
    cfgWithNegative: CfgSchema.optional(),
    /** The negative prompt used when the request has none (empty or absent). */
    negative: z.string().optional(),
    sampler: z.string().min(1).optional(),
    scheduler: z.string().min(1).optional(),
    /** The user's value of a knob, laid over its own default (`models.params`, `applyModelParams`); a shipped manifest has none. */
    params: KnobValuesSchema.optional(),
  }),
  profiles: z
    .strictObject({
      sketch: ManifestProfileSchema,
      standard: ManifestProfileSchema,
      detail: ManifestProfileSchema,
    })
    .catchall(ManifestProfileSchema),
  /**
   * The model's own aspect ratios beyond the five presets of `models.list` (16:9, 4:3, 1:1,
   * 3:4, 9:16), such as `21:9`; absent means the presets only.
   */
  aspects: z.array(z.string().regex(RATIO)).min(1).optional(),
  refine: z.strictObject({ to: ProfileNameSchema, strategy: z.string().min(1) }).optional(),
  // not strict: an entry stored before the prompt assistant's per-model hints were dropped still carries `prompting`, and is read without it
  dialect: z.object({ transparent: AffixSchema.optional() }).optional(),
  advanced: z
    .strictObject({
      steps: RangeSchema.optional(),
      cfg: RangeSchema.optional(),
      sampler: z.array(z.string().min(1)).min(1).optional(),
      scheduler: z.array(z.string().min(1)).min(1).optional(),
      /**
       * What suits the model, a part of `sampler` / `scheduler`: written by the studio when it widens the lists with every name the engine
       * offers (`withEngineSampling`), never in a manifest file, where `sampler` / `scheduler` themselves say what suits.
       */
      suited: z
        .strictObject({
          sampler: z.array(z.string().min(1)).min(1).optional(),
          scheduler: z.array(z.string().min(1)).min(1).optional(),
        })
        .optional(),
    })
    .optional(),
  /**
   * The model's own knobs: literal inputs of its graph that a request may set, by name (`shift`, `guidance`). The template
   * catalog reads them from the graph; an adapter with a graph of its own lists them here.
   */
  knobs: ManifestKnobsSchema.optional(),
  /**
   * The model files by role (`diffusion`, `textEncoder`, `vae`, …) and where each can be downloaded from: role → `{ folder, default, variants }`, every variant a pinned URL with size and sha256 and its file
   * name the URL's last segment. Absent for a model with no files of its own (the stub).
   */
  sources: z.record(z.string().min(1), ModelRoleSourcesSchema).optional(),
  loras: ManifestLorasSchema.optional(),
  /** Makes the model a row of the «Дифузія» catalog; needs `sources`, and every source role needs a kind. */
  catalog: ManifestCatalogSchema.optional(),
  /** The model runs on a provider's server: it has no files on this PC, so no `sources`, no `loras` and no `catalog`. */
  remote: ManifestRemoteSchema.optional(),
});

/**
 * An adapter's `manifest.json`, validated at startup. Beyond the shape it
 * checks what ties fields together: at least one mode, `cfgWithNegative` when the negative
 * needs cfg > 1, a dialect sentence when transparency comes from the prompt, a declared
 * `refine.to` profile and consistent variants (`variantIssues`).
 */
export const ManifestSchema = ManifestShape.superRefine((manifest, ctx) => {
  for (const issue of crossFieldIssues(manifest)) {
    ctx.addIssue({ code: 'custom', ...issue });
  }
});
/** An adapter's manifest. */
export type Manifest = z.infer<typeof ManifestSchema>;

/** What a mode declares that its `size` cannot honour: an `init` size without an init image, a grid or area cap without `firstRef`. */
function modeIssues(name: string, mode: ManifestMode): { path: string[]; message: string }[] {
  const issues: { path: string[]; message: string }[] = [];
  if (mode.size === 'init' && !modeInputs(mode).init) {
    issues.push({ path: ['modes', name, 'size'], message: 'size "init" needs an init image' });
  }
  for (const key of ['grid', 'areaMax'] as const) {
    if (mode[key] !== undefined && mode.size !== 'firstRef') {
      issues.push({ path: ['modes', name, key], message: `${key} needs size "firstRef"` });
    }
  }
  return issues;
}

function crossFieldIssues(
  manifest: z.infer<typeof ManifestShape>,
): { path: string[]; message: string }[] {
  const issues: { path: string[]; message: string }[] = [];
  if (Object.keys(manifest.modes).length === 0) {
    issues.push({ path: ['modes'], message: 'Declare at least one mode' });
  }
  for (const [name, mode] of Object.entries(manifest.modes)) {
    issues.push(...modeIssues(name, mode));
    for (const knob of (mode.knobs ?? []).filter((one) => !(one in (manifest.knobs ?? {})))) {
      issues.push({ path: ['modes', name, 'knobs'], message: `Unknown knob ${knob}` });
    }
  }
  if (manifest.features.negative === 'cfg>1' && manifest.defaults.cfgWithNegative === undefined) {
    issues.push({
      path: ['defaults', 'cfgWithNegative'],
      message: 'features.negative "cfg>1" needs defaults.cfgWithNegative',
    });
  }
  if (manifest.features.transparent === 'prompt' && manifest.dialect?.transparent === undefined) {
    issues.push({
      path: ['dialect', 'transparent'],
      message: 'features.transparent "prompt" needs dialect.transparent',
    });
  }
  if (manifest.refine !== undefined && !(manifest.refine.to in manifest.profiles)) {
    issues.push({ path: ['refine', 'to'], message: `Unknown profile ${manifest.refine.to}` });
  }
  issues.push(
    ...remoteManifestIssues(manifest),
    ...variantIssues(manifest),
    ...defaultOptionIssues(manifest),
    ...catalogIssues(manifest),
  );
  return issues;
}

interface Issue {
  path: string[];
  message: string;
}

/**
 * The role's own checks: its default is never a `barred` variant (a community one, except in a model of `hub` source: the checkpoint of an
 * installed repo is its role's default), ids are unique, and `cpu` sits on the text encoder only.
 */
function roleIssues(role: string, entry: ModelRoleSources, barred?: 'community'): Issue[] {
  const issues: Issue[] = [];
  const at = ['sources', role];
  if (!entry.variants.some((variant) => variant.id === entry.default)) {
    issues.push({
      path: [...at, 'default'],
      message: `sources.${role}: the default ${entry.default} is not one of its variants`,
    });
  } else if (entry.variants.find((variant) => variant.id === entry.default)?.origin === barred) {
    issues.push({
      path: [...at, 'default'],
      message: `sources.${role}: the default ${entry.default} must be an official variant, never a community one`,
    });
  }
  const seen = new Set<string>();
  entry.variants.forEach((variant, index) => {
    if (seen.has(variant.id)) {
      issues.push({
        path: [...at, 'variants', String(index), 'id'],
        message: `sources.${role}: the variant id ${variant.id} is used twice`,
      });
    }
    seen.add(variant.id);
    if ('cpu' in variant && variant.cpu === true && role !== TEXT_ENCODER_ROLE) {
      issues.push({
        path: [...at, 'variants', String(index), 'cpu'],
        message: `sources.${role}: only the ${TEXT_ENCODER_ROLE} role can run on the CPU`,
      });
    }
  });
  return issues;
}

/**
 * The variants of every role agree: a role's `default` names one of its variants, its variant ids are
 * unique, two variants never save to one path (the file name is the URL's last segment; compared per folder across
 * all roles, case-insensitively as Windows does), and `cpu` appears on the text encoder role only (the engine's notes:
 * only the encoder moves). A malformed URL is an issue of its own, never a throw here.
 */
function variantIssues(manifest: z.infer<typeof ManifestShape>): Issue[] {
  const issues: Issue[] = [];
  const paths = new Map<string, string>();
  const barred = manifest.catalog?.source === 'hub' ? undefined : 'community';
  for (const [role, entry] of Object.entries(manifest.sources ?? {})) {
    issues.push(...roleIssues(role, entry, barred));
    entry.variants.forEach((variant, index) => {
      if (!ModelVariantSchema.safeParse(variant).success) {
        return; // its own field issues say why
      }
      const path = `${entry.folder}/${variantFileName(variant)}`
        .replaceAll('\\', '/')
        .toLowerCase();
      const owner = paths.get(path);
      if (owner !== undefined) {
        issues.push({
          path: ['sources', role, 'variants', String(index), 'url'],
          message: `sources.${role}: ${path} is also the file of ${owner}`,
        });
      }
      paths.set(path, `${role}/${variant.id}`);
    });
  }
  return issues;
}

/**
 * A catalog model has files to weigh: `sources` is there, every role of it has a kind (by name or in `catalog.roles`), and
 * `catalog.roles` names only roles the manifest has, so the memory judgement never meets a file of an unknown kind.
 */
function catalogIssues(manifest: z.infer<typeof ManifestShape>): Issue[] {
  const { catalog, sources } = manifest;
  if (catalog === undefined) {
    return [];
  }
  if (sources === undefined) {
    return [
      { path: ['catalog'], message: 'A catalog model needs sources: it has no files to weigh' },
    ];
  }
  const issues: Issue[] = Object.keys(sources)
    .filter((role) => catalogRoleKind(catalog, role) === undefined)
    .map((role) => ({
      path: ['catalog', 'roles', role],
      message: `sources.${role} has no kind: name it in catalog.roles`,
    }));
  for (const [role, entry] of Object.entries(sources)) {
    if (catalog.source !== 'local' && entry.variants.some(({ origin }) => origin === 'local')) {
      issues.push({
        path: ['sources', role],
        message: `sources.${role}: a file of the user's own belongs to catalog.source "local" only`,
      });
    }
  }
  for (const role of Object.keys(catalog.roles ?? {})) {
    if (!(role in sources)) {
      issues.push({
        path: ['catalog', 'roles', role],
        message: `catalog.roles.${role} names a role the manifest does not have`,
      });
    }
  }
  return issues;
}

/** The default sampler and scheduler must be among the offered ones, so the UI can preselect it. */
function defaultOptionIssues(
  manifest: z.infer<typeof ManifestShape>,
): { path: string[]; message: string }[] {
  const issues: { path: string[]; message: string }[] = [];
  for (const key of ['sampler', 'scheduler'] as const) {
    const offered = manifest.advanced?.[key];
    const fallback = manifest.defaults[key];
    if (offered !== undefined && fallback !== undefined && !offered.includes(fallback)) {
      issues.push({
        path: ['advanced', key],
        message: `advanced.${key} must list the default ${fallback}`,
      });
    }
  }
  return issues;
}

/** What a mode takes, with the implications spelled out (`strength` or `mask` ⇒ init). */
export interface ModeInputs {
  /** Allowed ref count; `{ min: 0, max: 0 }` when the mode takes no refs. */
  readonly refs: { readonly min: number; readonly max: number };
  /** The mode requires an init image. */
  readonly init: boolean;
  /** The mode requires a mask. */
  readonly mask: boolean;
  /** The mode's named picture inputs; empty when it declares none. */
  readonly images: ManifestImages;
  /** The default strength when the mode takes one, else `undefined`. */
  readonly strength: number | undefined;
  /** What sets the output size: the request's aspect, the first ref's own proportion or the init image's own size. */
  readonly size: 'aspect' | 'firstRef' | 'init';
  /** A `firstRef` mode's own grid, when the manifest states one (see {@link firstRefGrid}). */
  readonly grid: number | undefined;
  /** A `firstRef` mode's largest area side, when the manifest states one. */
  readonly areaMax: number | undefined;
}

/** Spells out what a manifest mode takes, so core and the UI read one interpretation. */
export function modeInputs(mode: ManifestMode): ModeInputs {
  const mask = mode.mask ?? false;
  return {
    refs: mode.refs ?? { min: 0, max: 0 },
    init: mode.init ?? (mode.strength !== undefined || mask),
    mask,
    images: mode.images ?? {},
    strength: mode.strength,
    size: mode.size ?? 'aspect',
    grid: mode.grid,
    areaMax: mode.areaMax,
  };
}

/** The grid an engine draws in when a manifest declares no limits. */
export const DEFAULT_DRAW_GRID = 8;

/**
 * The grid a `firstRef` mode takes its area in: the mode's own `grid`, else the model's `limits.multipleOf`, else
 * {@link DEFAULT_DRAW_GRID}. The one reader of that fact for core, the adapter checks and `models.list`.
 */
export const firstRefGrid = (
  mode: Pick<ModeInputs, 'grid'>,
  limits: { readonly multipleOf: number } | undefined,
): number => mode.grid ?? limits?.multipleOf ?? DEFAULT_DRAW_GRID;

/** The grid `firstRefSize` snaps to when its caller states none: the step of Qwen's edit node. */
export const FIRST_REF_GRID = 32;

/**
 * Python's `round()`, which ComfyUI's size node uses: a half goes to the even neighbour (`Math.round` takes it up). The
 * only place the two differ is an exact tie, e.g. 32.5 grid steps.
 */
function roundHalfToEven(value: number): number {
  const floor = Math.floor(value);
  if (value - floor === 0.5) {
    return floor % 2 === 0 ? floor : floor + 1;
  }
  return Math.round(value);
}

/**
 * The output size of a `size: 'firstRef'` mode: the first ref's aspect `r = width / height`
 * at the profile's area `longSide²`, each side snapped to the mode's `grid` (32 where none is given) —
 * `w = round(sqrt(L²·r) / 32) · 32`, `h = round(sqrt(L² / r) / 32) · 32` with `L = longSide`, where `round` sends a
 * half to the even neighbour, as the Qwen edit node does (a 4225 × 4096 ref at 1024 is a tie: 32.5 steps → 32, not 33).
 * Pure; core's resolver and the adapter both call it, so the frame's recorded
 * size and the engine's real size cannot drift apart. A side never drops below one grid step.
 */
export function firstRefSize(
  ref: { readonly width: number; readonly height: number },
  longSide: number,
  grid: number = FIRST_REF_GRID,
): { readonly width: number; readonly height: number } {
  const ratio = ref.width / ref.height;
  const snap = (side: number): number => Math.max(grid, roundHalfToEven(side / grid) * grid);
  return {
    width: snap(Math.sqrt(longSide * longSide * ratio)),
    height: snap(Math.sqrt((longSide * longSide) / ratio)),
  };
}

/**
 * The variant of a role the job loads: the one named by `id` when the role has it, else the role's default (an
 * absent or stale id, such as a job row written before variants). Throws when the manifest has no such role, which
 * is a bug of the caller: ask only for roles the adapter loads.
 */
export function roleVariant(
  manifest: Pick<Manifest, 'sources'>,
  role: string,
  id?: string,
): ModelVariant {
  const entry = manifest.sources?.[role];
  if (entry === undefined) {
    throw new Error(`The manifest has no sources.${role}`);
  }
  const found =
    entry.variants.find((variant) => variant.id === id) ??
    entry.variants.find((variant) => variant.id === entry.default);
  if (found === undefined) {
    throw new Error(`sources.${role} has no variant ${entry.default}`);
  }
  return found;
}

/**
 * The files a job loads, by role: for each role the variant in `chosen` (role → variant id) when the role
 * has it, else the default, with that file's sha256. `undefined` when the manifest has no `sources` (the stub), so
 * the job carries no `files` at all. A stale id in `chosen` falls back to the default and is never an error.
 */
export function resolveModelFiles(
  manifest: Pick<Manifest, 'sources'>,
  chosen: Readonly<Record<string, string>> = {},
): ResolvedFiles | undefined {
  if (manifest.sources === undefined) {
    return undefined;
  }
  return Object.fromEntries(
    Object.keys(manifest.sources).map((role) => {
      const variant = roleVariant(manifest, role, chosen[role]);
      return [role, { variant: variant.id, sha256: variant.sha256 }];
    }),
  );
}

/**
 * Whether some text encoder variant can run on the processor (`cpu: true`): the studio offers its GPU / CPU switch
 * then, and places the encoder on the CPU only when the job's own variant allows it.
 */
export function canRunOnCpu(manifest: Pick<Manifest, 'sources'>): boolean {
  return (
    manifest.sources?.[TEXT_ENCODER_ROLE]?.variants.some((variant) => variant.cpu === true) === true
  );
}
