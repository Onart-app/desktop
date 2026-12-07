/**
 * A model file of the user's own as a model: which family its header names, which entry it runs on and the manifest
 * that makes it one row of its own. A family is read from the file alone, never guessed: an entry whose main file has the same
 * architecture signature. Pure.
 */
import { catalogRoleKind, LOCAL_RANK } from '@onart/contracts';

import { reasonOf } from './cause.ts';
import { UNKNOWN_LICENSE } from './derive.ts';
import { isShardName } from './local-file.ts';
import { originOf, variantOf } from './local-draft.ts';
import { mainRoleOf } from './signature.ts';

import type { Reason } from './cause.ts';
import type { LocalDraft } from './local-draft.ts';
import type {
  DiffusionCause,
  FamilyFrom,
  FileSignature,
  LocalFolder,
  Manifest,
  TemplateEntry,
} from '@onart/contracts';

/** The choice that runs a whole checkpoint on the generic graph, with no family's parameters. */
export const GENERIC_FAMILY = 'generic';

export type { LocalDraft } from './local-draft.ts';

/** The entries a family is looked for among, the generic graph and the user's choice of family for this file. */
export interface FamilyContext {
  /** The entries the catalog serves. */
  readonly entries: readonly TemplateEntry[];
  /** The generic checkpoint graph (`GENERIC_CHECKPOINT`). */
  readonly generic: TemplateEntry;
  /** `models.families[id]`: an entry id, `generic`, or nothing; a stale one counts as nothing. */
  readonly chosen: string | undefined;
  /** The signatures of the families whose template waits for the engine: a file of one of them reads «Потрібне оновлення рушія». */
  readonly waiting?: readonly FileSignature[];
  /**
   * The engine's node list has the GGUF twins of the loaders (the pack is in): a GGUF file is judged as a bare file of its family.
   * Without it, or false, a GGUF waits for the engine.
   */
  readonly gguf?: boolean;
  /** The smallest a file of a Hugging Face repo is to count as a model there; the catalog's own floor (a gigabyte) when absent. */
  readonly minModelBytes?: number;
}

/** What a file comes to: the entry it runs on, or why it does not, and what the select of its family may offer. */
export interface LocalJudgement {
  /** The model's entry; absent when the file cannot run (`reason` says why). Its hash is a placeholder until the file's is counted. */
  readonly entry?: TemplateEntry;
  readonly reason?: string;
  /** With `reason`: the same reason as a code. */
  readonly cause?: DiffusionCause;
  /** The id of the entry the file runs on (or takes its parameters from); absent on the generic graph with none. */
  readonly family?: string;
  readonly familyFrom: FamilyFrom;
  /** The entries (and `generic` for a whole checkpoint) the user may choose among, the ones of the file's own signature first. */
  readonly candidates: readonly string[];
  /** The entry whose key names the file has but not its shapes. */
  readonly similar?: string;
  /** With `reason`: a `part` of a model, a `format` the engine does not read, or a family the `engine` waits for. */
  readonly refusal?: 'part' | 'format' | 'engine';
}

const rankOf = (entry: TemplateEntry): number => entry.manifest.catalog?.rank ?? 0;
const byRank = (a: TemplateEntry, b: TemplateEntry): number =>
  rankOf(a) - rankOf(b) || a.manifest.id.localeCompare(b.manifest.id);

/** The loader folder of an entry's main weights. */
function loaderOf(entry: TemplateEntry): LocalFolder | undefined {
  const role = mainRoleOf(entry);
  const folder = (role === undefined ? undefined : entry.manifest.sources?.[role]?.folder)?.split(
    '/',
  )[0];
  return folder === 'checkpoints' || folder === 'diffusion_models' ? folder : undefined;
}

/** Whether the graph fixes a LoRA in place (an add-on role): such an entry is nobody's default. */
const fixesLora = ({ manifest }: TemplateEntry): boolean =>
  Object.keys(manifest.sources ?? {}).some(
    (role) => catalogRoleKind(manifest.catalog ?? {}, role) === 'addon',
  );

const ids = (list: readonly TemplateEntry[]): string[] => list.map((entry) => entry.manifest.id);

/** The entries of `folder`'s loader, in the catalog's order. */
const loading = (entries: readonly TemplateEntry[], folder: LocalFolder): TemplateEntry[] =>
  entries.filter((entry) => loaderOf(entry) === folder).toSorted(byRank);

/** The entry a family settles on among those of one signature: the lowest rank with no LoRA fixed in its graph, else the lowest. */
const defaultOf = (list: readonly TemplateEntry[]): TemplateEntry | undefined =>
  list.find((entry) => !fixesLora(entry)) ?? list[0];

/** The parameters a generic graph takes from the family it was matched to: everything a model's own numbers are, never its graph or files. */
function parametersOf(family: Manifest): Partial<Manifest> {
  return {
    // the family's knob values belong to its own graph: the generic one has no knobs
    defaults: Object.fromEntries(
      Object.entries(family.defaults).filter(([name]) => name !== 'params'),
    ) as Manifest['defaults'],
    profiles: family.profiles,
    features: family.features,
    ...(family.limits === undefined ? {} : { limits: family.limits }),
    ...(family.advanced === undefined ? {} : { advanced: family.advanced }),
    ...(family.aspects === undefined ? {} : { aspects: family.aspects }),
    ...(family.dialect === undefined ? {} : { dialect: family.dialect }),
    ...(family.loras === undefined ? {} : { loras: family.loras }),
  };
}

/** The sizes (long side of each profile, the limits) a UNet trained at 512 or 768 draws at; the generic graph's own are for 1024. */
const SIZES: Readonly<
  Record<number, { sketch: number; standard: number; detail: number; min: number; max: number }>
> = {
  512: { sketch: 384, standard: 512, detail: 768, min: 256, max: 1024 },
  768: { sketch: 576, standard: 768, detail: 1152, min: 384, max: 1536 },
};

/** The cross-attention width a UNet's training size follows from: 768 → 512, 1024 → 768, anything else the generic graph's own. */
const TRAINED_AT: Readonly<Record<number, number>> = { 768: 512, 1024: 768 };

/** The generic graph's numbers for a file of no family: the size its cross-attention says, else its own. */
function sizedFrom(generic: Manifest, attentionWidth: number | undefined): Partial<Manifest> {
  const trained = attentionWidth === undefined ? undefined : TRAINED_AT[attentionWidth];
  const sizes = trained === undefined ? undefined : SIZES[trained];
  if (sizes === undefined) {
    return {};
  }
  const longSide = { sketch: sizes.sketch, standard: sizes.standard, detail: sizes.detail };
  return {
    limits: { ...generic.limits, minSide: sizes.min, maxSide: sizes.max, multipleOf: 8 },
    profiles: {
      ...generic.profiles,
      sketch: { ...generic.profiles.sketch, longSide: longSide.sketch },
      standard: { ...generic.profiles.standard, longSide: longSide.standard },
      detail: { ...generic.profiles.detail, longSide: longSide.detail },
    },
  };
}

const shortOf = (id: string): string => id.replaceAll(/[^a-z0-9]/g, '').slice(0, 16);

/**
 * `base` with the file swapped into its main role: the same graph, bindings, modes, limits, defaults, LoRA block and the other roles'
 * files, the manifest of a model of its own row. `family` is the entry whose parameters it carries; its version stays in the manifest,
 * so a frame's `adapterVersion` says which graph made it.
 */
function withFile(
  base: TemplateEntry,
  draft: LocalDraft,
  family: string | undefined,
): TemplateEntry | undefined {
  const role = mainRoleOf(base);
  const { manifest } = base;
  if (role === undefined || manifest.catalog === undefined) {
    return undefined;
  }
  const { roles, memory, defaultsSource } = manifest.catalog;
  const variant = variantOf(draft);
  const origin = originOf(draft);
  const sources = {
    ...manifest.sources,
    [role]: {
      folder: draft.pinned?.folder ?? draft.folder,
      default: variant.id,
      variants: [variant],
    },
  };
  return {
    ...base,
    manifest: {
      ...manifest,
      id: draft.id,
      short: shortOf(draft.id),
      label: origin.label,
      license: {
        name: draft.read.spec?.license ?? UNKNOWN_LICENSE,
        commercial: 'unknown',
      },
      sources,
      catalog: {
        ...origin.catalog,
        rank: LOCAL_RANK,
        defaultsSource,
        ...(roles === undefined ? {} : { roles }),
        ...(memory === undefined ? {} : { memory }),
        ...(draft.read.signature === undefined ? {} : { signature: draft.read.signature }),
        ...(family === undefined ? {} : { family }),
      },
    },
  };
}

/** The file on the graph of the family's own entry. */
const onEntry = (family: TemplateEntry, draft: LocalDraft): TemplateEntry | undefined =>
  withFile(family, draft, family.manifest.id);

/** The file on the generic checkpoint graph: with the numbers of `family` when one was read, else those its header says. */
function onGeneric(
  { generic }: FamilyContext,
  draft: LocalDraft,
  family: TemplateEntry | undefined,
): TemplateEntry | undefined {
  const parameters =
    family === undefined
      ? sizedFrom(generic.manifest, draft.read.attentionWidth)
      : parametersOf(family.manifest);
  return withFile(
    { ...generic, manifest: { ...generic.manifest, ...parameters } },
    draft,
    family?.manifest.id,
  );
}

const refused = (
  { text, cause }: Reason,
  candidates: readonly string[] = [],
  refusal?: LocalJudgement['refusal'],
): LocalJudgement => ({
  reason: text,
  cause,
  familyFrom: 'none',
  candidates,
  ...(refusal === undefined ? {} : { refusal }),
});

/** The entries of the folder's own loader whose main file has the file's `exact` signature. */
const exactIn = (draft: LocalDraft, entries: readonly TemplateEntry[]): TemplateEntry[] => {
  const exact = draft.read.signature?.exact;
  return exact === undefined
    ? []
    : entries.filter(
        (entry) =>
          entry.manifest.catalog?.signature?.exact === exact && loaderOf(entry) === draft.folder,
      );
};

/** The reason of a file that is no model whatever it holds (its name, its place, its format), or `undefined`. */
function byName(draft: LocalDraft, twoFolders: boolean): LocalJudgement | undefined {
  const { read } = draft;
  if (isShardName(draft.file)) {
    return refused(reasonOf('shard'));
  }
  if (twoFolders) {
    return refused(reasonOf('two-folders'));
  }
  if (read.lora === true) {
    return refused(reasonOf('lora'));
  }
  return read.kind === 'unreadable' ? refused(reasonOf('unreadable')) : undefined;
}

/** The reason of a file that holds no model of a family: a part of one, a layout the engine has no loader for, half a model, a bare file in a whole one's folder. */
function byContent(draft: LocalDraft): LocalJudgement | undefined {
  const { read } = draft;
  if (read.part !== undefined) {
    return refused(reasonOf('part', { part: read.part }), [], 'part');
  }
  if (read.foreign === true) {
    return refused(reasonOf('foreign'), [], 'format');
  }
  if (read.kind === 'tensors' && read.shape === 'half') {
    return refused(reasonOf('half'));
  }
  return draft.folder === 'checkpoints' && read.shape === 'bare'
    ? refused(reasonOf('bare-in-checkpoints'))
    : undefined;
}

/**
 * The reason of a file that is no model whatever its family, or `undefined`. A file whose header holds an entry's `exact` signature is
 * that family's whatever shape it has (a bare-shaped file of a checkpoint family runs), and is judged by the family's rules, never by
 * what it seems to hold; one whose signature is a family the engine waits for says so.
 */
function noModel(
  draft: LocalDraft,
  twoFolders: boolean,
  context: FamilyContext,
): LocalJudgement | undefined {
  const named = byName(draft, twoFolders);
  if (named !== undefined || (draft.read.kind === 'gguf' && !drawsGguf(draft, context))) {
    return named ?? waits(draft, context.entries);
  }
  const exact = draft.read.signature?.exact;
  if (exactIn(draft, context.entries).length > 0) {
    return undefined;
  }
  return exact !== undefined && context.waiting?.some((one) => one.exact === exact) === true
    ? refused(reasonOf('engine-update'), [], 'engine')
    : byContent(draft);
}

/**
 * Whether a GGUF is judged as a bare file of its family: the engine has the pack, the file lies where the unet loader reads it and is
 * no whole checkpoint (`CheckpointLoaderSimple` has no twin).
 */
const drawsGguf = (draft: LocalDraft, context: FamilyContext): boolean =>
  context.gguf === true && draft.folder !== 'checkpoints' && draft.read.shape !== 'whole';

/** A GGUF waits for the engine's pack; its signature, once read, still says which family it is. */
function waits(draft: LocalDraft, entries: readonly TemplateEntry[]): LocalJudgement {
  const exact = draft.read.signature?.exact;
  const own = defaultOf(
    entries
      .filter((entry) => exact !== undefined && entry.manifest.catalog?.signature?.exact === exact)
      .toSorted(byRank),
  );
  return {
    ...refused(reasonOf('engine-update'), [], 'engine'),
    ...(own === undefined ? {} : { family: own.manifest.id, familyFrom: 'file' as const }),
  };
}

/** A judgement that runs on `entry`, or the refusal the entry cannot be made. */
const runsOn = (
  entry: TemplateEntry | undefined,
  how: {
    readonly family?: TemplateEntry | undefined;
    readonly from: FamilyFrom;
    readonly candidates: readonly string[];
    readonly similar?: string | undefined;
  },
): LocalJudgement =>
  entry === undefined
    ? refused(reasonOf('unread'), how.candidates)
    : {
        entry,
        familyFrom: how.from,
        candidates: how.candidates,
        ...(how.family === undefined ? {} : { family: how.family.manifest.id }),
        ...(how.similar === undefined ? {} : { similar: how.similar }),
      };

/** A whole checkpoint in `checkpoints`: its family's entry when that is a checkpoint, else the generic graph; it always runs. */
function judgeWhole(draft: LocalDraft, context: FamilyContext): LocalJudgement {
  const { entries, chosen } = context;
  const signature = draft.read.signature;
  const exact = entries.filter(
    (e) => signature && e.manifest.catalog?.signature?.exact === signature.exact,
  );
  const names =
    exact.length > 0
      ? []
      : entries.filter(
          (e) => signature && e.manifest.catalog?.signature?.names === signature.names,
        );
  const candidates = [...ids((exact.length > 0 ? exact : names).toSorted(byRank)), GENERIC_FAMILY];
  const picked = entries.find((entry) => entry.manifest.id === chosen);
  if (chosen === GENERIC_FAMILY) {
    return runsOn(onGeneric(context, draft, undefined), { from: 'chosen', candidates });
  }
  if (picked !== undefined) {
    return runsOn(
      loaderOf(picked) === 'checkpoints'
        ? onEntry(picked, draft)
        : onGeneric(context, draft, picked),
      { family: picked, from: 'chosen', candidates },
    );
  }
  const own = defaultOf(
    exact.filter((entry) => loaderOf(entry) === 'checkpoints').toSorted(byRank),
  );
  if (own !== undefined) {
    return runsOn(onEntry(own, draft), { family: own, from: 'file', candidates });
  }
  const bare = defaultOf(exact.toSorted(byRank));
  if (bare !== undefined) {
    return runsOn(onGeneric(context, draft, bare), { family: bare, from: 'file', candidates });
  }
  return runsOn(onGeneric(context, draft, undefined), {
    from: 'none',
    candidates,
    similar: defaultOf(names.toSorted(byRank))?.manifest.id,
  });
}

/** A bare (or whole) file in `diffusion_models` or `unet`: the family's bare entry; with no family it waits for his choice. */
function judgeBare(draft: LocalDraft, context: FamilyContext): LocalJudgement {
  const { entries, chosen } = context;
  const bare = loading(entries, 'diffusion_models');
  const signature = draft.read.signature;
  const exact = bare.filter(
    (e) => signature && e.manifest.catalog?.signature?.exact === signature.exact,
  );
  const names = bare.filter(
    (e) => signature && e.manifest.catalog?.signature?.names === signature.names,
  );
  const candidates = ids(exact.length > 0 ? exact : names.length > 0 ? names : bare);
  const picked = entries.find((entry) => entry.manifest.id === chosen);
  if (picked !== undefined) {
    return loaderOf(picked) === 'diffusion_models'
      ? runsOn(onEntry(picked, draft), { family: picked, from: 'chosen', candidates })
      : refused(reasonOf('needs-parts'), candidates);
  }
  if (signature === undefined) {
    return refused(reasonOf('format'), candidates);
  }
  const own = defaultOf(exact);
  if (own !== undefined) {
    return runsOn(onEntry(own, draft), { family: own, from: 'file', candidates });
  }
  if (entries.some((entry) => entry.manifest.catalog?.signature?.exact === signature.exact)) {
    return refused(reasonOf('needs-parts'), candidates);
  }
  const like = defaultOf(names);
  return like === undefined
    ? refused(reasonOf('unread'), candidates)
    : {
        ...refused(reasonOf('similar', { label: like.manifest.label }), candidates),
        similar: like.manifest.id,
      };
}

/**
 * What a file comes to: the reason it is no model (a part, a LoRA, a format, a shape), else the entry it runs on — the
 * family's with the file swapped, the generic checkpoint graph for a whole checkpoint, or nothing until the user names a family. `twoFolders`
 * says the engine's list gives this name from more than one place.
 */
export function judgeLocal(
  draft: LocalDraft,
  context: FamilyContext,
  twoFolders = false,
): LocalJudgement {
  const none = noModel(draft, twoFolders, context);
  if (none !== undefined) {
    return none;
  }
  if (draft.folder === 'checkpoints') {
    return judgeWhole(draft, context);
  }
  const bare = judgeBare(draft, context);
  // a GGUF of a family with no bare entry keeps the reason it had before the pack
  return bare.entry === undefined && draft.read.kind === 'gguf'
    ? waits(draft, context.entries)
    : bare;
}
