import { fitTier, isUrlVariant, LOCAL_MAKER, LOCAL_RANK, roleVariant } from '@onart/contracts';

import { providerOfUrl } from '../../hub/index.ts';
import { UNKNOWN_LICENSE } from '../../template-catalog/index.ts';

import { diffusionNeedMb } from './need.ts';

import type { RoleVariants } from './need.ts';
import type {
  DiffusionCause,
  DiffusionEntry,
  DiffusionLocal,
  Manifest,
  ManifestCatalog,
  ModelFilesSummary,
  ModelVariantId,
  Provider,
} from '@onart/contracts';

/**
 * The provider of each catalog source when no file names a host: a template's page and files are Hugging Face's (ComfyUI is how the studio
 * runs a model, no source), a file of his own is `local` (no list names it), an adapter's model is Hugging Face's.
 */
const PROVIDER_OF_SOURCE = {
  template: 'huggingface',
  adapter: 'huggingface',
  local: 'local',
  hub: 'huggingface',
} as const satisfies Record<ManifestCatalog['source'], Provider>;

/** The host the files of `manifest` come from: the first role's default file with an address names it, else the source's own. */
function providerOf(manifest: CatalogManifest): Provider {
  const host = Object.keys(manifest.sources ?? {})
    .map((role) => roleVariant(manifest, role))
    .filter(isUrlVariant)
    .map((variant) => providerOfUrl(variant.url))
    .find((one) => one !== undefined);
  return host ?? PROVIDER_OF_SOURCE[manifest.catalog.source];
}

// One row of the «Дифузія» catalog from a manifest: sizes, fit and how much of it is on this PC. Pure.

/** A manifest that is a row of the catalog: it carries a `catalog` block (and, by the schema, `sources`). */
export type CatalogManifest = Manifest & { readonly catalog: ManifestCatalog };

/** Whether the manifest is a row of the catalog. */
export const isCatalogManifest = (manifest: Manifest): manifest is CatalogManifest =>
  manifest.catalog !== undefined;

/**
 * Whether one file of a model is here: `present` is judged by file name and size over the model roots (never by hash, x10), `queued`
 * means it waits in the download queue or is being downloaded.
 */
export interface FilePresence {
  readonly role: string;
  readonly variant: ModelVariantId;
  readonly present: boolean;
  readonly queued: boolean;
}

/** The memory this PC offers, from the last good readings; `null` is a reading the PC has not given. */
export interface MemoryBudget {
  readonly gpuTotalMb: number | null;
  readonly ramTotalMb: number | null;
}

/** How much of the chosen set is on this PC. */
function installedOf(
  chosen: readonly { present: boolean; queued: boolean }[],
): DiffusionEntry['installed'] {
  const present = chosen.filter((file) => file.present).length;
  if (chosen.length === 0) {
    return 'none';
  }
  if (present === chosen.length) {
    return 'complete';
  }
  if (chosen.some((file) => !file.present && file.queued)) {
    return 'downloading';
  }
  return present > 0 ? 'partial' : 'none';
}

/** The files a model loads, one per role (a role without a choice loads its default): their size and whether each is here or queued. */
function chosenSet(manifest: Manifest, files: readonly FilePresence[], chosen: RoleVariants) {
  return Object.keys(manifest.sources ?? {}).map((role) => {
    const variant = roleVariant(manifest, role, chosen[role]);
    const seen = files.find((file) => file.role === role && file.variant === variant.id);
    return {
      role,
      bytes: variant.bytes,
      present: seen?.present === true,
      queued: seen?.queued === true,
    };
  });
}

/** Whether any file of a model, of any role and any variant, is on this PC or on its way. */
export const holdsAnyFile = (files: readonly FilePresence[]): boolean =>
  files.some((file) => file.present || file.queued);

/**
 * Where the files `manifest` loads (`chosen`, else the defaults) stand on this PC, in the row's words (`installed`), with the size of the
 * set and of what is not here. Judged by name and size over `files`.
 */
export function modelFilesSummary(
  manifest: Manifest,
  files: readonly FilePresence[],
  chosen: RoleVariants,
): ModelFilesSummary {
  const set = chosenSet(manifest, files, chosen);
  const sum = (list: readonly { bytes: number }[]): number =>
    list.reduce((total, file) => total + file.bytes, 0);
  const lacking = set.filter((file) => !file.present);
  return {
    installed: installedOf(set),
    bytes: sum(set),
    missingBytes: sum(lacking),
    ...(lacking.length === 0 ? {} : { missing: lacking.map((file) => file.role) }),
  };
}

/**
 * The row of `manifest` for the files `chosen` (a role without a choice loads its default): `bytes` of the set, `missingBytes` of what
 * `files` does not show present, the memory `need` and its `fit` against `budget` (`unknown` without a GPU reading), and `installed`
 * — `complete` when every chosen file is here, else `downloading` while one of the missing waits in the queue, else `partial` or `none`.
 * The row has no `thumb`: the committed picture is the server's to register.
 */
export function catalogRow(
  manifest: CatalogManifest,
  files: readonly FilePresence[],
  budget: MemoryBudget,
  chosen: RoleVariants,
): DiffusionEntry {
  const here = modelFilesSummary(manifest, files, chosen);
  const needMb = diffusionNeedMb(manifest, chosen);
  const { catalog } = manifest;
  return {
    id: manifest.id,
    label: manifest.label,
    maker: catalog.maker,
    ...(catalog.params === undefined ? {} : { params: catalog.params }),
    modes: Object.keys(manifest.modes),
    license: {
      ...(manifest.license.name === UNKNOWN_LICENSE ? {} : { name: manifest.license.name }),
      commercial: manifest.license.commercial,
      ...(manifest.license.url === undefined ? {} : { url: manifest.license.url }),
    },
    bytes: here.bytes,
    missingBytes: here.missingBytes,
    fit: fitTier({ needMb, gpuTotalMb: budget.gpuTotalMb, ramTotalMb: budget.ramTotalMb }),
    needMb,
    installed: here.installed,
    source: catalog.source,
    provider: providerOf(manifest),
    rank: catalog.rank,
    ...(catalog.starter === true ? { starter: true as const } : {}),
    ...(catalog.date === undefined ? {} : { date: catalog.date }),
    ...(catalog.card === undefined ? {} : { card: catalog.card }),
  };
}

/** The maker an unbuilt template shows: the index it came from, since nothing else is known before its files are read. */
const UNBUILT_MAKER = 'ComfyUI';

/** The rank of the first unbuilt template: below every built model, in the index's order of use. */
const UNBUILT_RANK_BASE = 100_000;

/** What the catalog knows of a template it could not build. */
export interface UnbuiltTemplate {
  /** The id the row carries. */
  readonly id: string;
  readonly title: string;
  /** Why it is not a model yet, in plain words. */
  readonly reason: string;
  /** The reason as a code; absent on a row stored before codes. */
  readonly cause?: DiffusionCause;
  readonly date?: string;
  /**
   * Set for a model file of the user's own that cannot run (or whose hash is still being counted): the row is of `source` `local`, its
   * maker is the file's, and it carries the file's real size.
   */
  readonly local?: DiffusionLocal;
  /** With `local`: the file's size in bytes. */
  readonly bytes?: number;
}

/**
 * The row of a template the studio could not build into a model: listed with its reason, never hidden, with no files
 * to install and no memory to judge. `place` is its order in the index's use.
 */
export function unbuiltRow(template: UnbuiltTemplate, place: number): DiffusionEntry {
  const { local } = template;
  return {
    id: template.id,
    label: template.title,
    maker: local === undefined ? UNBUILT_MAKER : LOCAL_MAKER,
    modes: [],
    license: { commercial: 'unknown' },
    bytes: template.bytes ?? 0,
    missingBytes: 0,
    fit: 'unknown',
    installed: 'none',
    source: local === undefined ? 'template' : 'local',
    provider: PROVIDER_OF_SOURCE[local === undefined ? 'template' : 'local'],
    rank: local === undefined ? UNBUILT_RANK_BASE + place : LOCAL_RANK,
    ...(local === undefined ? {} : { local }),
    ...(template.date === undefined ? {} : { date: template.date }),
    unbuilt: template.reason,
    ...(template.cause === undefined ? {} : { cause: template.cause }),
  };
}
