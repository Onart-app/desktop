/**
 * Builds the entry JSON from the converted and bound template, the planned files and the review data:
 * the manifest with its `catalog` block, the graph, the bindings and the graph's sha256. Pure but for the hash.
 */
import { createHash } from 'node:crypto';

import { canonicalGraph, catalogRoleKind, TemplateEntrySchema } from '@onart/contracts';

import { familiesOf } from './bases.ts';
import { profilesOf, stepsRangeOf, withRuleSteps } from './entry-profiles.ts';
import { withOwnModes } from './join-modes.ts';
import { knobsOf } from './knobs.ts';
import { pictureModeOf } from './picture-modes.ts';

import type { NodeSpecs } from './bind-read.ts';
import type { PlannedRole, PlannedVariant } from './planned.ts';
import type { Bound } from './bind.ts';
import type { IndexEntry } from './index-entry.ts';
import type { KnobSplice } from './knobs.ts';
import type { Review } from './review.ts';
import type { FileSignature, RoleKind, TemplateEntry } from '@onart/contracts';

/** The templates package the entries were read from. */
const TEMPLATES_PACKAGE = 'comfyui-workflow-templates';

/**
 * The list of an advanced control: what suits the model, its default first. The review names more than the template's own pick where the
 * family's official template or its card uses another; every other name the engine offers joins when the models are listed.
 */
const offered = (own: readonly string[] | undefined, fallback: string): string[] => [
  fallback,
  ...(own ?? []).filter((name) => name !== fallback),
];

/** The next manifest version: unchanged when the graph is, else the patch bumped (frame keys follow the version). */
export function nextVersion(
  previous: { version: string; graphSha256: string } | undefined,
  graphSha256: string,
): string {
  if (previous === undefined) {
    return '1.0.0';
  }
  if (previous.graphSha256 === graphSha256) {
    return previous.version;
  }
  const [major = 1, minor = 0, patch = 0] = previous.version.split('.').map(Number);
  return `${String(major)}.${String(minor)}.${String(patch + 1)}`;
}

/** The kind of the roles a template names its files by; any other role (`lora`, `modelPatches`) is an add-on. */
const KIND_OF_ROLE: Readonly<Record<string, RoleKind>> = {
  diffusion: 'diffusion',
  checkpoint: 'checkpoint',
  textEncoder: 'encoder',
  vae: 'vae',
};

/** The kind of a role, from its name less its number: `checkpoint2`, `diffusion2`, `vae2`, `textEncoder3` and `lora` all name one. */
const kindOfRole = (role: string): RoleKind => KIND_OF_ROLE[role.replace(/\d+$/, '')] ?? 'addon';

/**
 * The file whose VAE decides what the model writes: the default of the first VAE role in the graph's order, else of the first whole
 * checkpoint (its VAE keys travel with it). `undefined` when the entry has neither.
 */
export function vaeFileOf(roles: readonly PlannedRole[]): PlannedVariant | undefined {
  const holder =
    roles.find(({ role }) => kindOfRole(role) === 'vae') ??
    roles.find(({ role }) => kindOfRole(role) === 'checkpoint');
  return holder?.variants.find(({ id }) => id === holder.default);
}

/** The roles whose kind the contract's own table (`diffusion`, `textEncoder`, `vae`) does not say. */
export function rolesTable(roles: readonly PlannedRole[]): Record<string, RoleKind> {
  const table: Record<string, RoleKind> = {};
  for (const { role } of roles) {
    const kind = kindOfRole(role);
    if (catalogRoleKind({}, role) !== kind) {
      table[role] = kind;
    }
  }
  return table;
}

/** What the builder reads. */
export interface BuildInput {
  readonly review: Review;
  /** The engine kind the entry runs on. */
  readonly engine: string;
  readonly index: IndexEntry;
  readonly template: { readonly name: string; readonly sha256: string };
  readonly bound: Bound;
  readonly roles: readonly PlannedRole[];
  /** The version of the templates package the template was read from. */
  readonly templatesVersion: string;
  /** The entry as it was committed before, for the version. */
  readonly previous?: { version: string; graphSha256: string };
  /** The engine's node list: with it the entry's graph is read for the model's own knobs; without, it has none. */
  readonly specs?: NodeSpecs;
  /** Knobs the graph has no node for (`KnobSplice`), by name: the adapter package's, for this template. */
  readonly splices?: Readonly<Record<string, KnobSplice>>;
  /** The Hugging Face repos whose LoRAs the model takes (`loras.hub.baseModels`); none: LoRAs come from the folder only. */
  readonly bases?: readonly string[];
  /** Whether the entry's VAE writes an alpha channel (`writesAlpha`): the entry then offers a transparent background. Absent: no. */
  readonly alpha?: boolean;
}

/**
 * How a prompt asks for a transparent background when the review has no words of its own for the model. The review may improve
 * the words; only the VAE decides whether the entry offers the feature.
 */
const NEUTRAL_TRANSPARENT = { suffix: ', transparent background' };

/** The dialect of an entry: the transparency words when its VAE writes alpha, and the review's own dialect over them. */
function dialectOf({ review, alpha }: BuildInput) {
  const dialect = {
    ...(alpha === true ? { transparent: review.transparent ?? NEUTRAL_TRANSPARENT } : {}),
    ...review.dialect,
  };
  return Object.keys(dialect).length === 0 ? {} : { dialect };
}

/** `{ [key]: value }`, or nothing when the value is absent. */
const opt = <K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> =>
  value === undefined ? {} : ({ [key]: value } as Record<K, V>);

/** The defaults: the template's own steps, cfg, sampler and scheduler (the review may add a negative). */
function defaultsOf(input: BuildInput, cfg: number) {
  const { proposal } = input.bound;
  return {
    steps: input.review.distilled?.steps ?? proposal.steps,
    cfg,
    ...opt('cfgWithNegative', input.review.cfgWithNegative),
    ...opt('negative', input.review.negative),
    ...opt('sampler', proposal.sampler),
    ...opt('scheduler', proposal.scheduler),
  };
}

/**
 * The advanced controls: the reviewed ranges, and the lists with the template's sampler and scheduler in them. A template with no
 * cfg to propose (a `BasicGuider` path with no guidance node) has no cfg range, a template with no step count to write (fixed sigmas)
 * has a range of one step, and one with no sampler name has no list: the controls do not show.
 */
function advancedOf({ review, bound }: BuildInput) {
  const { proposal } = bound;
  return {
    steps: stepsRangeOf({ review, bound }),
    ...(proposal.cfg === undefined ? {} : { cfg: review.advanced.cfg }),
    ...(proposal.sampler === undefined
      ? {}
      : { sampler: offered(review.advanced.sampler, proposal.sampler) }),
    ...(proposal.scheduler === undefined
      ? {}
      : { scheduler: offered(review.advanced.scheduler, proposal.scheduler) }),
  };
}

/** The most LoRAs one request may chain, and the strength slider: the Qwen-Image adapter's. */
const LORA_MAX = 4;
const LORA_STRENGTH = { min: -2, max: 2, step: 0.05, default: 1 };
/** What makes a file a LoRA, in every naming the engine loads (kohya, diffusers, PEFT, XLabs, LoHa, LoKr): one down and one up tensor. */
export const GENERIC_LORA_KEYS = [
  String.raw`[._]lora\d*[_.](linear_layer\.)?(A|down)\.|\.(hada_w1_a|lokr_w1(_a)?)$`,
  String.raw`[._]lora\d*[_.](linear_layer\.)?(B|up)\.|\.(hada_w2_a|lokr_w2(_a)?)$`,
];

/**
 * The LoRA block of a built entry. The studio holds no key map of the model, so `match` only recognises a LoRA by its key names
 * (`generic`): a file passes as `unknown`, never as checked for this model. A model with no base model names its family, which its
 * Hugging Face list searches for. Absent when the graph has nowhere to splice a chain.
 */
function lorasOf({ bound, bases, index, review }: BuildInput) {
  if (bound.bindings.model === undefined) {
    return {};
  }
  if (review.loras !== undefined) {
    return { loras: review.loras };
  }
  const hasBases = bases !== undefined && bases.length > 0;
  const family = hasBases ? undefined : familiesOf(index.models)[0];
  return {
    loras: {
      max: LORA_MAX,
      strength: LORA_STRENGTH,
      match: { generic: true, keys: GENERIC_LORA_KEYS },
      ...(bound.bindings.clip === undefined ? {} : { encoder: true }),
      ...(hasBases ? { hub: { baseModels: bases } } : {}),
      ...(family === undefined ? {} : { family }),
    },
  };
}

/**
 * The stored entry of an unchanged graph with the LoRA block of `from`, built later from the same graph; `stored` itself when it
 * already has that block. Only the block and the chain's place (the model's and the clip's) move: the entry's version and files stay, since a new plan of the files
 * can name another folder, name or hash (a clash with a later template, a renamed repo, a re-upload) and an installed model would
 * read as missing.
 */
export function withLoraBlock(stored: TemplateEntry, from: TemplateEntry): TemplateEntry {
  const { loras } = from.manifest;
  const { model, clip } = from.bindings;
  const same =
    JSON.stringify([stored.manifest.loras, stored.bindings.model, stored.bindings.clip]) ===
    JSON.stringify([loras, model, clip]);
  return same || loras === undefined || model === undefined
    ? stored
    : {
        ...stored,
        manifest: { ...stored.manifest, loras },
        bindings: { ...stored.bindings, model, ...(clip === undefined ? {} : { clip }) },
      };
}

/** `part` without its `knobs` key. */
const withoutKnobs = <T extends { knobs?: unknown }>(part: T): Omit<T, 'knobs'> =>
  Object.fromEntries(Object.entries(part).filter(([key]) => key !== 'knobs')) as Omit<T, 'knobs'>;

/**
 * The stored entry with its knobs read again from its own graph and bindings over `specs` (and `splices`, the adapter package's); `stored`
 * itself when they and the modes of its own graphs (`withOwnModes`) are the same. Graph, hash, version and files stay, so no frame key moves; a knob a later rule drops is left out
 * of a rerun with a warning.
 */
export function withKnobs(
  stored: TemplateEntry,
  specs: NodeSpecs,
  splices?: Readonly<Record<string, KnobSplice>>,
): TemplateEntry {
  const read = knobsOf(stored.graph, stored.bindings, specs, splices);
  const same =
    JSON.stringify([stored.manifest.knobs ?? {}, stored.bindings.knobs ?? {}]) ===
    JSON.stringify([read.knobs, read.bindings]);
  if (same) {
    return withOwnModes(stored);
  }
  const bindings = withoutKnobs(stored.bindings);
  const manifest = withoutKnobs(stored.manifest);
  const has = Object.keys(read.knobs).length > 0;
  // the modes that run a graph of their own follow (their knobs, and whether they take the LoRA block a refresh may have added)
  return withOwnModes({
    ...stored,
    manifest: has ? { ...manifest, knobs: read.knobs } : manifest,
    bindings: has ? { ...bindings, knobs: read.bindings } : bindings,
  });
}

/**
 * The stored entry of an unchanged graph with the transparency of `from`: whether it offers a transparent background and the words
 * that ask for it. A capability is no change of the graph, so its hash, version, frame keys and files stay, as in
 * {@link withLoraBlock}; `stored` itself when they are the same.
 */
export function withTransparency(stored: TemplateEntry, from: TemplateEntry): TemplateEntry {
  const { transparent } = from.manifest.features;
  const words = from.manifest.dialect?.transparent;
  if (
    stored.manifest.features.transparent === transparent &&
    JSON.stringify(stored.manifest.dialect?.transparent) === JSON.stringify(words)
  ) {
    return stored;
  }
  const { dialect: old, ...rest } = stored.manifest;
  const dialect: Record<string, unknown> = { ...old };
  if (words === undefined) {
    delete dialect.transparent;
  } else {
    dialect.transparent = words;
  }
  return TemplateEntrySchema.parse({
    ...stored,
    manifest: {
      ...rest,
      features: { ...rest.features, transparent },
      ...(Object.keys(dialect).length === 0 ? {} : { dialect }),
    },
  });
}

/**
 * The entry with the architecture signature of its main file (`catalog.signature`); itself when there is none to give or it is the
 * same. Like {@link withLoraBlock}, a fact about the files and no change of the graph: the hash, version and files stay, so no frame
 * key moves.
 */
export function withSignature(
  stored: TemplateEntry,
  signature: FileSignature | undefined,
): TemplateEntry {
  const { catalog } = stored.manifest;
  return signature === undefined ||
    catalog === undefined ||
    JSON.stringify(catalog.signature) === JSON.stringify(signature)
    ? stored
    : { ...stored, manifest: { ...stored.manifest, catalog: { ...catalog, signature } } };
}

/**
 * The stored entry of an unchanged graph with the sampler and scheduler lists of `from`, which say what suits the model (the graph hash
 * does not cover them, and an older build stored a common list there); `stored` itself when they are the same. Only a control it already
 * has moves, and only to a list holding its default. The version and files stay, as in {@link withLoraBlock}.
 */
export function withOwnSampling(stored: TemplateEntry, from: TemplateEntry): TemplateEntry {
  const { advanced, defaults } = stored.manifest;
  const listOf = (key: 'sampler' | 'scheduler'): Partial<Record<typeof key, string[]>> => {
    const own = from.manifest.advanced?.[key];
    const fallback = defaults[key];
    return advanced?.[key] === undefined ||
      own === undefined ||
      (fallback !== undefined && !own.includes(fallback))
      ? {}
      : { [key]: own };
  };
  const next = { ...advanced, ...listOf('sampler'), ...listOf('scheduler') };
  return JSON.stringify(next) === JSON.stringify({ ...advanced })
    ? stored
    : { ...stored, manifest: { ...stored.manifest, advanced: next } };
}

/**
 * The stored entry of an unchanged graph with the reviewed words of `from`, the shipped entry of the same id: its label, short name,
 * licence and the catalog's maker, size, description, rank, date and card. An entry the studio built from a template by itself, before
 * the template was reviewed and shipped, reads «невідома» and sits at the end of the list until it takes them. The graph, hash,
 * version, files and modes stay, as in {@link withLoraBlock}; `stored` itself when the words are the same.
 */
export function withReviewedWords(stored: TemplateEntry, from: TemplateEntry): TemplateEntry {
  const { catalog } = stored.manifest;
  const own = from.manifest.catalog;
  if (catalog === undefined || own === undefined) {
    return stored;
  }
  const { label, short, license } = from.manifest;
  const words = {
    ...catalog,
    maker: own.maker,
    description: own.description,
    rank: own.rank,
    ...(own.params === undefined ? {} : { params: own.params }),
    ...(own.date === undefined ? {} : { date: own.date }),
    ...(own.card === undefined ? {} : { card: own.card }),
  };
  const next = { ...stored.manifest, label, short, license, catalog: words };
  return JSON.stringify(next) === JSON.stringify(stored.manifest)
    ? stored
    : TemplateEntrySchema.parse({ ...stored, manifest: next });
}

/**
 * The stored entry of an unchanged graph with the roles of `from` it lacks (a file the graph names that an older binder did not see: a
 * LoRA the template fixes in place), so the model reads incomplete until that file is there instead of failing at the engine. The roles
 * it has stay as they are, for the reason {@link withLoraBlock} gives; `stored` itself when nothing is missing.
 */
export function withMissingRoles(stored: TemplateEntry, from: TemplateEntry): TemplateEntry {
  const sources = stored.manifest.sources ?? {};
  const missing = Object.keys(from.manifest.sources ?? {}).filter((role) => !(role in sources));
  if (missing.length === 0) {
    return stored;
  }
  const only = <T>(record: Readonly<Record<string, T>> | undefined): Record<string, T> =>
    Object.fromEntries(
      missing.flatMap((role) =>
        record !== undefined && role in record ? [[role, record[role]]] : [],
      ),
    ) as Record<string, T>;
  const kinds = { ...stored.manifest.catalog?.roles, ...only(from.manifest.catalog?.roles) };
  const { catalog } = stored.manifest;
  return TemplateEntrySchema.parse({
    ...stored,
    manifest: {
      ...stored.manifest,
      sources: { ...sources, ...only(from.manifest.sources) },
      ...(catalog === undefined ? {} : { catalog: { ...catalog, roles: kinds } }),
    },
    bindings: {
      ...stored.bindings,
      files: { ...stored.bindings.files, ...only(from.bindings.files) },
    },
  });
}

/** The roles with the review's extra files joined to their variants, the larger file first as the plan orders them. */
function withExtraVariants(roles: readonly PlannedRole[], extra: Review['extraVariants']) {
  return roles.map((role) => {
    const more = extra?.[role.role] ?? [];
    return more.length === 0
      ? role
      : { ...role, variants: [...role.variants, ...more].toSorted((a, b) => b.bytes - a.bytes) };
  });
}

/** The `catalog` block: where the entry came from and how the card shows it. */
function catalogOf(input: BuildInput) {
  const { review, index, roles } = input;
  const roleKinds = rolesTable(roles);
  const date = review.date ?? index.date;
  return {
    source: 'template',
    template: {
      package: TEMPLATES_PACKAGE,
      version: input.templatesVersion,
      name: input.template.name,
      sha256: input.template.sha256,
    },
    card: review.card,
    maker: review.maker,
    ...opt('params', review.params),
    description: review.description ?? index.description ?? review.label,
    rank: review.rank,
    ...opt('starter', review.starter),
    ...opt('date', date),
    ...(Object.keys(roleKinds).length === 0 ? {} : { roles: roleKinds }),
    ...(review.activationMb === undefined ? {} : { memory: { activationMb: review.activationMb } }),
    defaultsSource: review.defaultsSource,
    ...opt('previewDecoder', review.previewDecoder),
    ...opt('distilled', review.distilled),
  };
}

/** Builds and validates one entry; throws on anything the schema refuses. */
export function buildEntry(input: BuildInput): TemplateEntry {
  const { review, bound } = input;
  const roles = withExtraVariants(input.roles, review.extraVariants);
  const { proposal, bindings } = bound;
  const graphSha256 = createHash('sha256').update(canonicalGraph(bound.graph)).digest('hex');
  // No cfg to propose: a guider that takes none runs at 1, and the negative needs a cfg above 1.
  const cfg = proposal.cfg ?? 1;
  const read = knobsOf(bound.graph, bindings, input.specs, input.splices);
  // a graph that takes pictures is its own mode; the recipes' modes (a start image on a text-to-image graph) are read later (`withRecipes`)
  const picture = pictureModeOf(bound.graph, bindings);
  const manifest = {
    id: review.id,
    version: nextVersion(input.previous, graphSha256),
    label: review.label,
    short: review.short,
    engine: input.engine,
    license: review.license,
    modes:
      picture === undefined
        ? { t2i: { label: 'Text to image' } }
        : { [picture.name]: picture.mode },
    features: {
      negative: bindings.negative !== undefined && cfg > 1,
      transparent: input.alpha === true ? 'prompt' : false,
      seed: bindings.seed !== undefined,
      ...review.features,
    },
    limits: review.limits,
    defaults: defaultsOf(input, cfg),
    profiles: withRuleSteps(
      review.profiles ??
        profilesOf(Math.max(proposal.width, proposal.height), proposal.steps, review.limits),
      defaultsOf(input, cfg).steps,
      stepsRangeOf(input),
    ),
    ...opt('refine', review.refine),
    ...opt('aspects', review.aspects),
    ...dialectOf(input),
    advanced: advancedOf(input),
    ...(Object.keys(read.knobs).length === 0 ? {} : { knobs: read.knobs }),
    ...lorasOf(input),
    sources: Object.fromEntries(
      roles.map((role) => [
        role.role,
        { folder: role.folder, default: role.default, variants: role.variants },
      ]),
    ),
    catalog: catalogOf(input),
  };
  return TemplateEntrySchema.parse({
    manifest,
    graph: bound.graph,
    bindings:
      Object.keys(read.bindings).length === 0 ? bindings : { ...bindings, knobs: read.bindings },
    graphSha256,
  });
}
