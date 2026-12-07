import {
  ASPECT_PRESETS,
  BUILT_IN_PROFILE_NAMES,
  canRunOnCpu,
  connectionTypeOf,
  DEFAULT_PROFILE_NAME,
  firstRefGrid,
  modeInputs,
} from '@onart/contracts';

import type {
  Manifest,
  ManifestMode,
  ManifestProfile,
  ModelInfo,
  ModelKnobInfo,
  ModelModeInfo,
  ModelProfileInfo,
} from '@onart/contracts';

/** The cfg step when a manifest declares a range without one (`[min, max]`). */
const DEFAULT_CFG_STEP = 0.5;

/** One manifest mode as the UI sees it: its inputs, and a `firstRef` mode's grid (`firstRefGrid`); the shape it declares (an optional prompt, its own knobs, no LoRAs) when it does. */
export const describeMode = (
  manifest: Pick<Manifest, 'limits'>,
  name: string,
  mode: ManifestMode,
): ModelModeInfo => {
  const inputs = modeInputs(mode);
  return {
    name,
    label: mode.label ?? name,
    ...(mode.recommended === true ? { recommended: true as const } : {}),
    ...(mode.prompt === 'optional' ? { prompt: 'optional' as const } : {}),
    ...(mode.knobs === undefined ? {} : { knobs: [...mode.knobs] }),
    ...(mode.loras === false ? { loras: false as const } : {}),
    ...(mode.boxes === undefined ? {} : { boxes: mode.boxes }),
    inputs: {
      refs: inputs.refs.max === 0 ? null : { min: inputs.refs.min, max: inputs.refs.max },
      init: inputs.init,
      mask: inputs.mask,
      ...(Object.keys(inputs.images).length === 0
        ? {}
        : { images: Object.entries(inputs.images).map(([name, input]) => ({ name, ...input })) }),
      ...(inputs.strength === undefined ? {} : { strength: inputs.strength }),
      ...(inputs.size === 'aspect' ? {} : { size: inputs.size }),
      ...(inputs.size === 'firstRef' ? { grid: firstRefGrid(inputs, manifest.limits) } : {}),
    },
  };
};

const describeModes = (manifest: Manifest): ModelModeInfo[] =>
  Object.entries(manifest.modes).map(([name, mode]) => describeMode(manifest, name, mode));

/**
 * The cfg a negative prompt runs at, exactly as the resolver decides it: a
 * model whose negative needs cfg > 1 raises a cfg of 1 to `cfgWithNegative`; any other
 * profile keeps its cfg.
 */
const cfgWithNegative = (manifest: Manifest, cfg: number): number =>
  manifest.features.negative === 'cfg>1' && cfg <= 1
    ? (manifest.defaults.cfgWithNegative ?? cfg)
    : cfg;

const describeProfile = (
  manifest: Manifest,
  name: string,
  profile: ManifestProfile,
): ModelProfileInfo => {
  const cfg = profile.cfg ?? manifest.defaults.cfg;
  return {
    name,
    label: profile.label ?? name,
    longSide: profile.longSide,
    steps: profile.steps ?? manifest.defaults.steps,
    cfg,
    cfgWithNegative: cfgWithNegative(manifest, cfg),
    ...(name === DEFAULT_PROFILE_NAME ? { default: true as const } : {}),
  };
};

const describeProfiles = (manifest: Manifest): ModelProfileInfo[] => {
  const extras = Object.keys(manifest.profiles).filter(
    (name) => !(BUILT_IN_PROFILE_NAMES as readonly string[]).includes(name),
  );
  return [...BUILT_IN_PROFILE_NAMES, ...extras].flatMap((name) => {
    const profile = manifest.profiles[name];
    return profile === undefined ? [] : [describeProfile(manifest, name, profile)];
  });
};

/** The declared range, else the span of the values the profiles already use. */
const spanOf = (values: readonly number[]): { min: number; max: number } => ({
  min: Math.min(...values),
  max: Math.max(...values),
});

/** The options `advanced` accepts, the manifest default first when it is among them. */
const optionsOf = (offered: readonly string[] | undefined, preferred: string | undefined) =>
  preferred !== undefined && offered?.includes(preferred) === true
    ? [preferred, ...offered.filter((option) => option !== preferred)]
    : [...(offered ?? [])];

/**
 * The ratios the format row offers: the five presets and the manifest's own, each once, from the widest to the tallest
 * (`W:H` descending; a tie keeps the presets first), so a model's `3:2` or `21:9` stands where its shape belongs.
 */
const orderedAspects = (own: readonly string[] | undefined): string[] => {
  const shape = (ratio: string): number => {
    const [w = 1, h = 1] = ratio.split(':').map(Number);
    return w / h;
  };
  return [...new Set<string>([...ASPECT_PRESETS, ...(own ?? [])])].toSorted(
    (a, b) => shape(b) - shape(a),
  );
};

/** Which options suit the model, when the lists were widened with the engine's names (`withEngineSampling`); nothing otherwise. */
const describeSuited = (manifest: Manifest): Pick<ModelInfo, 'suited'> => {
  const suited = manifest.advanced?.suited;
  return suited === undefined
    ? {}
    : {
        suited: {
          samplers: optionsOf(suited.sampler, manifest.defaults.sampler),
          schedulers: optionsOf(suited.scheduler, manifest.defaults.scheduler),
        },
      };
};

/** The declared cfg range, widened to hold `span` unless it is fixed (min = max). */
const declaredCfg = (
  cfg: readonly number[],
  span: { min: number; max: number },
): { min: number; max: number } => {
  const [min = 0, max = 0] = cfg;
  return min < max ? { min: Math.min(min, span.min), max: Math.max(max, span.max) } : { min, max };
};

/**
 * The `steps` and `cfg` ranges of the sliders; without a declared range, the profiles' span. A cfg range that can change reaches the
 * profiles' own values too (a model's default may lie past the range its manifest declares); a fixed one stays as declared.
 */
const describeRanges = (
  manifest: Manifest,
  profiles: readonly ModelProfileInfo[],
): Pick<ModelInfo, 'steps' | 'cfg'> => {
  const steps = manifest.advanced?.steps;
  const cfg = manifest.advanced?.cfg;
  const cfgSpan = spanOf(profiles.flatMap((profile) => [profile.cfg, profile.cfgWithNegative]));
  return {
    steps: steps
      ? { min: Math.ceil(steps[0]), max: Math.floor(steps[1]) }
      : spanOf(profiles.map((profile) => profile.steps)),
    cfg: {
      ...(cfg ? declaredCfg(cfg, cfgSpan) : cfgSpan),
      step: cfg?.[2] ?? DEFAULT_CFG_STEP,
    },
  };
};

const describeSupports = (manifest: Manifest): ModelInfo['supports'] => ({
  loras: manifest.loras !== undefined,
  negative: manifest.features.negative !== false,
  transparent: manifest.features.transparent !== false,
  // present only when true: the «LoRA» section draws its Hugging Face view, a model with no base included (a search for its family)
  ...(manifest.loras === undefined ? {} : { loraHub: true }),
  // present only when true (some encoder variant has `cpu`), like `limits`: an older client keeps parsing the answer
  ...(canRunOnCpu(manifest) ? { cpuTextEncoder: true } : {}),
});

/**
 * The model's knobs as the panel draws them: the manifest's order, the engine's «advanced» ones last; `default` is the effective one
 * (the user's `defaults.params` over the graph's), `recommended` the graph's. Absent for a model with none.
 */
const describeKnobs = (manifest: Manifest): Pick<ModelInfo, 'knobs'> => {
  const knobs = Object.entries(manifest.knobs ?? {}).map(
    ([name, knob]): ModelKnobInfo =>
      ({
        ...knob,
        name,
        recommended: knob.default,
        default: manifest.defaults.params?.[name] ?? knob.default,
      }) as ModelKnobInfo,
  );
  return knobs.length === 0
    ? {}
    : {
        knobs: [
          ...knobs.filter(({ more }) => more !== true),
          ...knobs.filter(({ more }) => more === true),
        ],
      };
};

/**
 * Describes one manifest the way the UI draws it (`models.list`): pure, the
 * single place where manifest fields turn into panel controls, so a new model needs no UI
 * code. A manifest without `advanced.steps` / `advanced.cfg` gets the span of its profiles'
 * values as the range (the model accepts no `advanced` override for them, `validateRequest`).
 */
export const describeModel = (manifest: Manifest): ModelInfo => {
  const profiles = describeProfiles(manifest);
  return {
    id: manifest.id,
    name: manifest.label,
    engine: manifest.engine,
    modes: describeModes(manifest),
    profiles,
    aspects: orderedAspects(manifest.aspects),
    ...describeRanges(manifest, profiles),
    samplers: optionsOf(manifest.advanced?.sampler, manifest.defaults.sampler),
    schedulers: optionsOf(manifest.advanced?.scheduler, manifest.defaults.scheduler),
    ...describeKnobs(manifest),
    ...describeSuited(manifest),
    ...(manifest.limits === undefined
      ? {}
      : {
          limits: {
            minSide: manifest.limits.minSide,
            maxSide: manifest.limits.maxSide,
            ...(manifest.limits.maxPixels === undefined
              ? {}
              : { maxPixels: manifest.limits.maxPixels }),
          },
        }),
    ...(manifest.refine === undefined ? {} : { refine: { to: manifest.refine.to } }),
    supports: describeSupports(manifest),
    // a service keeps one connection, and its id is its type's; a protocol's connection says its type in its id
    ...(manifest.remote === undefined
      ? {}
      : {
          remote: {
            provider: manifest.remote.provider,
            type: connectionTypeOf(manifest.remote.provider),
            ...(manifest.remote.sizes === undefined ? {} : { sizes: manifest.remote.sizes }),
          },
        }),
  };
};

/**
 * Marks the default model in a `models.list` answer (the ONE owner of the rule): `latest` (the model of the user's
 * latest job) when it is listed, else the first listed model that is not a test model (`isTest`: the wiring knows which, core
 * names no adapter), else the first one. A remote model (it spends money) is never the default while a local model is listed.
 * Exactly one model of a non-empty list carries `default: true`; the order of the list does not change.
 */
export const markDefaultModel = (
  models: readonly ModelInfo[],
  latest: string | undefined,
  isTest: (model: ModelInfo) => boolean = () => false,
): ModelInfo[] => {
  const local = models.filter((model) => model.remote === undefined);
  const pool = local.length > 0 ? local : models;
  const chosen =
    pool.find((model) => model.id === latest) ?? pool.find((model) => !isTest(model)) ?? pool[0];
  return models.map((model) => (model === chosen ? { ...model, default: true as const } : model));
};
