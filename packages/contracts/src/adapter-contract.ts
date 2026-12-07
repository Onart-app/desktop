import { z } from 'zod';

import { canonicalJson } from './canonical-json.ts';
import {
  firstRefGrid,
  firstRefSize,
  ManifestSchema,
  modeInputs,
  resolveModelFiles,
} from './manifest.ts';
import { variantFileName } from './manifest-sources.ts';
import { drawnSize, EngineJobSchema, jobImages } from './resolved-job.ts';

import type { ModelAdapter } from './adapter.ts';
import type { KnobValue, ManifestKnob } from './knob.ts';
import type { Manifest, ManifestMode, ManifestProfile, ModeInputs } from './manifest.ts';
import type { EngineJob, ResolvedImage, ResolvedJob, ResolvedLora } from './resolved-job.ts';

/** What the adapter contract check can find wrong (one code per rule of {@link checkAdapter}). */
export const ADAPTER_ISSUE_CODES = [
  'manifest-invalid',
  'manifest-mismatch',
  'build-threw',
  'job-invalid',
  'engine-mismatch',
  'job-id-mismatch',
  'not-deterministic',
  'mutates-job',
  'input-missing',
  'prompt-missing',
  'seed-ignored',
  'size-ignored',
  'size-wrong',
  'lora-missing',
  'knob-ignored',
  'variant-missing',
  'files-default',
] as const;

/** One finding of the adapter contract check, with the mode / profile it was found in. */
export const AdapterIssueSchema = z.object({
  code: z.enum(ADAPTER_ISSUE_CODES),
  message: z.string().min(1),
  mode: z.string().optional(),
  profile: z.string().optional(),
});
/** One finding of the adapter contract check. */
export type AdapterIssue = z.infer<typeof AdapterIssueSchema>;

/** Optional knowledge of the engine's payload language that sharpens the check. */
export interface AdapterCheckOptions {
  /**
   * Reads the output size the engine will render from a job's payload, or undefined when
   * the payload does not say it directly. When given, every size is compared exactly.
   * The second argument is the check's own job, for what the payload leaves to the images it
   * names (an edit encoder sizes its latent from the first ref's own size).
   */
  readonly outputSize?: (
    built: EngineJob,
    job: ResolvedJob,
  ) => { width: number; height: number } | undefined;
}

const hex = (digit: number): string => digit.toString(16).padStart(2, '0').repeat(32);

/** A resolved image as core would hand it over; `index` keeps hashes and paths apart. */
const image = (
  ref: `frm_${string}` | `ast_${string}`,
  index: number,
  size = { width: 1000, height: 800 },
): ResolvedImage => ({
  ref,
  sha256: hex(index),
  path: `E:\\contract\\input-${String(index)}.png`,
  ...size,
});

const CHECK_LORAS: readonly ResolvedLora[] = [
  { name: 'contract\\first-lora.safetensors', sha256: hex(0xd1), strength: 0.8 },
  { name: 'second-lora.safetensors', sha256: hex(0xd2), strength: 0.45 },
];

/** A size of the given aspect at a long side, in whole pixels. */
const aspectSize = (longSide: number, ratio: number) => ({
  width: longSide,
  height: Math.max(1, Math.round(longSide * ratio)),
});

/** Half a size, for an init the adapter must scale up to the job's size. */
const halved = (size: { width: number; height: number }) => ({
  width: Math.max(1, Math.round(size.width / 2)),
  height: Math.max(1, Math.round(size.height / 2)),
});

interface Case {
  readonly mode: string;
  readonly profile: string;
  readonly job: ResolvedJob;
}

/** The ref counts a mode is tried with: its minimum and its maximum. */
const refCounts = (mode: ManifestMode): number[] => {
  const { refs } = modeInputs(mode);
  return [...new Set([refs.min, refs.max])];
};

/**
 * The size of the init image a mode is tried with: half the job's size, so an adapter has to bring the init to the job's size
 * (and says so); a `size: 'init'` mode has the init's own size by definition, and its mask is tied to that size.
 */
const initSize = (inputs: ModeInputs, size: { width: number; height: number }) =>
  inputs.size === 'init' ? size : halved(size);

/** The mode's named inputs, each filled to its most: the job's `images`, absent when the mode declares none. */
const namedImages = (inputs: ModeInputs): Pick<ResolvedJob, 'images'> =>
  Object.keys(inputs.images).length === 0
    ? {}
    : {
        images: Object.fromEntries(
          Object.entries(inputs.images).map(([name, { max }], at) => [
            name,
            Array.from({ length: max }, (_, index) =>
              image(
                `frm_00000005${String(at * 10 + index).padStart(2, '0')}`,
                0x40 + at * 10 + index,
              ),
            ),
          ]),
        ),
      };

/** One resolved job per mode × profile × ref count, valid for the manifest. */
const baseJob = (
  manifest: Manifest,
  names: { mode: string; profile: string },
  shape: { mode: ManifestMode; profile: ManifestProfile; refs: number },
): ResolvedJob => {
  const inputs = modeInputs(shape.mode);
  const size = aspectSize(shape.profile.longSide, 2 / 3);
  const strength = inputs.strength ?? (inputs.init ? 1 : undefined);
  const files = resolveModelFiles(manifest);
  return {
    jobId: 'job_0000000001',
    model: manifest.id,
    adapterVersion: `${manifest.version}+contract`,
    mode: names.mode,
    profile: names.profile,
    prompt: 'contract check prompt',
    promptResolved: 'contract check prompt, resolved',
    negative: manifest.features.negative === false ? '' : 'contract negative',
    seed: 1234,
    ...size,
    steps: shape.profile.steps ?? manifest.defaults.steps,
    cfg: shape.profile.cfg ?? manifest.defaults.cfg,
    ...(manifest.defaults.sampler === undefined ? {} : { sampler: manifest.defaults.sampler }),
    ...(manifest.defaults.scheduler === undefined
      ? {}
      : { scheduler: manifest.defaults.scheduler }),
    ...(strength === undefined ? {} : { strength }),
    transparent: false,
    refs: Array.from({ length: shape.refs }, (_, index) =>
      image(`frm_000000010${String(index % 10)}`, 0x10 + index),
    ),
    ...(inputs.init ? { init: image('ast_0000000200', 0x20, initSize(inputs, size)) } : {}),
    ...(inputs.mask ? { mask: image('ast_0000000300', 0x30, size) } : {}),
    ...namedImages(inputs),
    loras: [],
    ...(files === undefined ? {} : { files }),
  };
};

/**
 * A `firstRef` mode with no shape asked: the job has the first ref's proportion at the profile's long side, and again at the
 * area its request would set (`areaSide`, half the long side). The case `at` itself stands for a request that asked a shape.
 */
const ownShapeCases = (at: Case, longSide: number, grid: number): Case[] => {
  const [first] = at.job.refs;
  if (first === undefined) {
    return [];
  }
  const area = Math.max(grid, Math.round(longSide / 2 / grid) * grid);
  return [
    { ...at, job: { ...at.job, ...firstRefSize(first, longSide, grid) } },
    { ...at, job: { ...at.job, ...firstRefSize(first, area, grid), areaSide: area } },
  ];
};

/**
 * The case `at` as a frame one pixel short on each side whose engine draws the full box (`draw`, at the corner): what core
 * hands over when the frame's exact size is off the model's grid. An init and a mask tied to the frame keep its size.
 */
const offGridCase = (at: Case): Case => {
  const { job } = at;
  const size = { width: Math.max(1, job.width - 1), height: Math.max(1, job.height - 1) };
  const tied = (one: ResolvedImage | undefined) =>
    one?.width === job.width && one.height === job.height ? { ...one, ...size } : one;
  const init = tied(job.init);
  const mask = tied(job.mask);
  return {
    ...at,
    job: {
      ...job,
      ...size,
      draw: { width: job.width, height: job.height, left: 0, top: 0 },
      ...(init === undefined ? {} : { init }),
      ...(mask === undefined ? {} : { mask }),
    },
  };
};

const cases = (manifest: Manifest): Case[] =>
  Object.entries(manifest.modes).flatMap(([mode, modeSpec]) =>
    Object.entries(manifest.profiles).flatMap(([profile, profileSpec]) =>
      refCounts(modeSpec).flatMap((refs) => {
        const at = {
          mode,
          profile,
          job: baseJob(manifest, { mode, profile }, { mode: modeSpec, profile: profileSpec, refs }),
        };
        const own =
          modeInputs(modeSpec).size === 'firstRef' && refs > 0
            ? ownShapeCases(
                at,
                profileSpec.longSide,
                firstRefGrid(modeInputs(modeSpec), manifest.limits),
              )
            : [];
        return [at, offGridCase(at), ...own];
      }),
    ),
  );

/** Collects issues for one case; `build` never throws (a throw becomes an issue). */
interface Checker {
  readonly issues: AdapterIssue[];
  build(job: ResolvedJob): EngineJob | undefined;
  add(code: AdapterIssue['code'], message: string): void;
}

const makeChecker = (adapter: ModelAdapter, at: Case, issues: AdapterIssue[]): Checker => {
  const add = (code: AdapterIssue['code'], message: string): void => {
    issues.push({ code, message, mode: at.mode, profile: at.profile });
  };
  return {
    issues,
    add,
    build: (job) => {
      try {
        return adapter.buildJob(job);
      } catch (error) {
        add('build-threw', `buildJob threw: ${error instanceof Error ? error.message : 'error'}`);
        return undefined;
      }
    },
  };
};

/** The engine job is well-formed, for the manifest's engine, with the job's id and inputs. */
const checkShape = (manifest: Manifest, job: ResolvedJob, built: EngineJob, c: Checker): void => {
  const parsed = EngineJobSchema.safeParse(built);
  if (!parsed.success) {
    c.add('job-invalid', `not an EngineJob: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
  }
  if (built.engine !== manifest.engine) {
    c.add('engine-mismatch', `job for "${built.engine}", manifest says "${manifest.engine}"`);
  }
  if (built.jobId !== job.jobId) {
    c.add('job-id-mismatch', `job id ${built.jobId}, expected ${job.jobId}`);
  }
  const staged = new Map(built.inputs.map((input) => [input.sha256, input.source]));
  for (const one of jobImages(job)) {
    if (staged.get(one.sha256) !== one.path) {
      c.add('input-missing', `image ${one.ref} (${one.path}) is not among the job's inputs`);
    }
  }
  if (!canonicalJson(built.payload).includes(JSON.stringify(job.promptResolved).slice(1, -1))) {
    c.add('prompt-missing', 'the payload does not carry promptResolved');
  }
};

/** Same job twice → the same engine job; the input job (`before`, canonical) is left as it was. */
const checkPure = (job: ResolvedJob, before: string, built: EngineJob, c: Checker): void => {
  const again = c.build(structuredClone(job));
  if (again !== undefined && canonicalJson(again) !== canonicalJson(built)) {
    c.add('not-deterministic', 'two builds of the same job differ');
  }
  if (canonicalJson(job) !== before) {
    c.add('mutates-job', 'buildJob changed the ResolvedJob it was given');
  }
};

const differs = (c: Checker, built: EngineJob, job: ResolvedJob): boolean | undefined => {
  const other = c.build(job);
  return other === undefined
    ? undefined
    : canonicalJson(other.payload) !== canonicalJson(built.payload);
};

/**
 * The output size is the job's, in every mode: core settles a `firstRef` job's size too (the first ref's proportion at the
 * area, or the shape the request asked), and an engine that sizes its latent from the staged image itself (Qwen's edit
 * encoder does) must give the same size. `outputSize` reads what the payload renders.
 */
const checkSize = (
  context: { at: Case; options: AdapterCheckOptions; fromInit: boolean },
  built: EngineJob,
  c: Checker,
): void => {
  const { at, options, fromInit } = context;
  const { job } = at;
  const swapped: ResolvedJob = {
    ...job,
    width: job.height,
    height: job.width,
    ...(job.draw === undefined
      ? {}
      : { draw: { ...job.draw, width: job.draw.height, height: job.draw.width } }),
  };
  // a square size swapped is the same job: the first ref's own size at a small profile snaps to one; a `size: 'init'` job
  // takes its size from the staged init image, so only the size the payload renders can tell (`outputSize`)
  if (!fromInit && job.width !== job.height && differs(c, built, swapped) === false) {
    c.add('size-ignored', 'the payload does not change with the job size');
  }
  const expected = drawnSize(job);
  const actual = options.outputSize?.(built, job);
  if (actual !== undefined && canonicalJson(actual) !== canonicalJson(expected)) {
    c.add(
      'size-wrong',
      `renders ${String(actual.width)}×${String(actual.height)}, expected ${String(expected.width)}×${String(expected.height)}`,
    );
  }
};

/** A different seed changes the payload; each requested LoRA reaches it. */
const checkSeedAndLoras = (manifest: Manifest, at: Case, built: EngineJob, c: Checker): void => {
  if (manifest.features.seed && differs(c, built, { ...at.job, seed: at.job.seed + 1 }) === false) {
    c.add('seed-ignored', 'the payload does not change with the seed');
  }
  if (manifest.loras === undefined || manifest.modes[at.mode]?.loras === false) {
    return;
  }
  const loras = CHECK_LORAS.slice(0, manifest.loras.max);
  const withLoras = c.build({ ...at.job, loras });
  if (withLoras === undefined) {
    return;
  }
  const text = canonicalJson(withLoras.payload);
  for (const lora of loras) {
    if (!text.includes(JSON.stringify(lora.name).slice(1, -1))) {
      c.add('lora-missing', `LoRA ${lora.name} is not in the payload`);
    }
  }
  const stronger = loras.map((lora) => ({ ...lora, strength: lora.strength + 0.1 }));
  if (differs(c, withLoras, { ...at.job, loras: stronger }) === false) {
    c.add('lora-missing', 'the payload does not change with the LoRA strength');
  }
};

/** A value of a knob that is not its default and sits at the far end of what it takes: the probe of {@link checkKnobs}. */
const knobProbe = (knob: ManifestKnob): KnobValue => {
  switch (knob.kind) {
    case 'switch':
      return !knob.default;
    case 'choice':
      return knob.options.find((one) => one !== knob.default) ?? knob.default;
    case 'number':
      return knob.max === knob.default ? knob.min : knob.max;
  }
};

/**
 * Each knob of the manifest the mode has, moved off its default, changes the payload (`knob-ignored`): a knob the adapter drops is a
 * control that does nothing. A mode that lists its `knobs` has those only. A mode that takes references is judged with all it takes: a
 * knob may sit on a node only a picture reaches (the scale of a reference), and a graph with none has nothing to move.
 */
const checkKnobs = (manifest: Manifest, at: Case, built: EngineJob, c: Checker): void => {
  const mode = manifest.modes[at.mode];
  if (mode !== undefined && at.job.refs.length < modeInputs(mode).refs.max) {
    return;
  }
  const taken = mode?.knobs;
  for (const [name, knob] of Object.entries(manifest.knobs ?? {})) {
    if (taken !== undefined && !taken.includes(name)) {
      continue;
    }
    const moved = { ...at.job, params: { [name]: knobProbe(knob) } };
    if (differs(c, built, moved) === false) {
      c.add('knob-ignored', `the payload does not change with the knob ${name}`);
    }
  }
};

/**
 * Each non-default variant of each role changes the payload and puts its file name in it (`variant-missing`), and a
 * job with no `files` (a row written before variants) builds the defaults (`files-default`).
 */
const checkVariants = (manifest: Manifest, at: Case, built: EngineJob, c: Checker): void => {
  if (manifest.sources === undefined) {
    return;
  }
  const bare: ResolvedJob = { ...at.job };
  delete bare.files;
  const old = c.build(bare);
  if (old !== undefined && canonicalJson(old.payload) !== canonicalJson(built.payload)) {
    c.add('files-default', 'a job without files does not build the default variants');
  }
  for (const [role, entry] of Object.entries(manifest.sources)) {
    for (const variant of entry.variants.filter((one) => one.id !== entry.default)) {
      const files = { ...at.job.files, [role]: { variant: variant.id, sha256: variant.sha256 } };
      const other = c.build({ ...at.job, files });
      const name = variantFileName(variant);
      if (
        other !== undefined &&
        (canonicalJson(other.payload) === canonicalJson(built.payload) ||
          !canonicalJson(other.payload).includes(JSON.stringify(name).slice(1, -1)))
      ) {
        c.add('variant-missing', `${role} variant ${variant.id}: ${name} is not in the payload`);
      }
    }
  }
};

/** Parses the manifest file and compares it with the adapter's own manifest. */
const checkManifest = (adapter: ModelAdapter, manifestJson: unknown): AdapterIssue[] => {
  const parsed = ManifestSchema.safeParse(manifestJson);
  if (!parsed.success) {
    return parsed.error.issues.map((issue) => ({
      code: 'manifest-invalid' as const,
      message: `${issue.path.join('.') || '(root)'}: ${issue.message}`,
    }));
  }
  return canonicalJson(parsed.data) === canonicalJson(adapter.manifest)
    ? []
    : [{ code: 'manifest-mismatch', message: 'adapter.manifest is not the parsed manifest.json' }];
};

/**
 * The adapter contract check: pure, no test runner, no Node, so
 * every adapter's own test runs it and expects `[]`. It checks that `manifest.json` parses
 * and is the adapter's manifest; and for every mode × profile (refs at the mode's minimum
 * and maximum, an init / mask when the mode takes one) that `buildJob` returns a valid
 * `EngineJob` for the manifest's engine with the job's id, stages every image, carries
 * `promptResolved`, is deterministic and leaves its input alone, follows the seed, follows
 * the job's size (a `firstRef` mode is tried with the size core settles with no shape asked, `firstRefSize` of the first
 * ref at the profile's long side and at the job's `areaSide`, and with a shape of its own; when `options.outputSize` reads the
 * payload, the size must equal the job's draw box (`drawnSize`: the frame's size when the job has none); every case is tried
 * again as a frame a pixel short whose engine draws the full box; an init is half the job's size (a `size: 'init'` mode: its own size),
 * so an img2img adapter has to scale it), and, when the manifest takes
 * LoRAs, carries every requested LoRA by name and follows its strength; changes the payload with each of the manifest's knobs moved
 * off its default (`knob-ignored`); and, when the manifest has `sources`, builds
 * a job with no `files` as the defaults and loads each non-default variant by its file name.
 */
export function checkAdapter(
  adapter: ModelAdapter,
  manifestJson: unknown,
  options: AdapterCheckOptions = {},
): AdapterIssue[] {
  const issues = checkManifest(adapter, manifestJson);
  if (issues.length > 0) {
    return issues;
  }
  const { manifest } = adapter;
  for (const at of cases(manifest)) {
    const c = makeChecker(adapter, at, issues);
    const before = canonicalJson(at.job);
    const built = c.build(at.job);
    if (built === undefined) {
      continue;
    }
    checkShape(manifest, at.job, built, c);
    checkPure(at.job, before, built, c);
    checkSize(
      { at, options, fromInit: modeInputs(manifest.modes[at.mode] ?? {}).size === 'init' },
      built,
      c,
    );
    checkSeedAndLoras(manifest, at, built, c);
    checkKnobs(manifest, at, built, c);
    checkVariants(manifest, at, built, c);
  }
  return issues;
}
