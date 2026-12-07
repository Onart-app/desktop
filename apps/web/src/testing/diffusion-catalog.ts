import { DIFFUSION_FIELDS, FACETS_SHOWN, fitTier, SIZE_CLASSES } from '@onart/contracts';

import { docOf } from './doc.ts';

import type {
  DiffusionCatalog,
  DiffusionCatalogInput,
  DiffusionDetail,
  DiffusionEntry,
  DiffusionFacetsInput,
  Facet,
  Filters,
  ModelFileInfo,
  ModelParams,
  ModelTargetFiles,
} from '@onart/contracts';

/** A text as the studio's narrowing compares it: letters and digits only, lower case (core's `foldText`, copied for the double). */
const foldText = (text: string): string =>
  text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .replaceAll(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

/** A row as the test writes it: what the studio would read from the manifests; the size, the presence and the fit are derived (`entriesOf`). */
export type EntryMeta = Omit<DiffusionEntry, 'bytes' | 'missingBytes' | 'installed' | 'fit'> & {
  /** The size of the chosen set when no files are listed for the model (the real one is the sum of its listed files). */
  bytes?: number;
};

/** What the double knows of the catalog: the rows' fixed facts, the PC the marks are judged for and the cards' texts. */
export interface DiffusionCatalogState {
  entries: EntryMeta[];
  /** The GPU's total memory the fit is judged against; null = no reading, every fit is `unknown`. */
  gpuTotalMb: number | null;
  ramMb: number | null;
  /** The text of a card (README and description) by model id; a model with none answers a short default. */
  readmes: Record<string, string>;
  /** `models.detail` answers `NOT_FOUND` / `offline` (see `fetch`) for these ids. */
  fetch: DiffusionDetail['fetch'];
  /** The manifests' recommended values by model id (the card's notches). */
  recommended: Record<string, ModelParams>;
}

/** The picture ids (32 hex) of a model's card: two to a model, so the strip has a tile past the thumbnail. */
const hex = (seed: number): string => seed.toString(16).padStart(32, '0');
const imagePath = (seed: number): `/hub/images/${string}` => `/hub/images/${hex(seed)}`;

/** The thumbnail path of the fixture entry `n`. */
const thumbOf = (n: number): `/hub/images/${string}` => imagePath(n);

const entry = (
  id: string,
  rest: Omit<EntryMeta, 'id' | 'modes' | 'source' | 'provider' | 'thumb'> & Partial<EntryMeta>,
  n: number,
): EntryMeta => ({
  id,
  modes: ['t2i'],
  source: 'template',
  provider: 'huggingface',
  thumb: thumbOf(n),
  ...rest,
});

/**
 * Six models of the catalog (rows of every tier on a 12 GB card with 64 GB of RAM, a licence of every kind but one): FLUX.1 schnell (green, 12B), Z-Image-Turbo
 * (green, 6B), Stable Diffusion 3.5 Large (yellow, 8B, restricted), HiDream-I1 (red, 17B), Anima (green, 2B, outputs only, the newest) and Qwen-Image 2.1
 * (yellow, 20B, a hand adapter with the modes of its manifest). Ranks put them in this order.
 */
const demoEntries = (): EntryMeta[] => [...firstEntries(), ...laterEntries()];

const firstEntries = (): EntryMeta[] => [
  entry(
    'flux-schnell',
    {
      label: 'FLUX.1 schnell',
      maker: 'Black Forest Labs',
      params: '12B',
      license: { name: 'Apache 2.0', commercial: 'yes' },
      needMb: 9000,
      rank: 1,
      date: '2025-08-01',
      card: 'black-forest-labs/FLUX.1-schnell',
    },
    1,
  ),
  entry(
    'z-image-turbo',
    {
      label: 'Z-Image-Turbo',
      maker: 'Tongyi-MAI',
      params: '6B',
      license: { name: 'Apache 2.0', commercial: 'yes' },
      needMb: 7000,
      rank: 2,
      date: '2025-11-27',
      card: 'Tongyi-MAI/Z-Image-Turbo',
    },
    2,
  ),
  entry(
    'sd3.5-large',
    {
      label: 'Stable Diffusion 3.5 Large',
      maker: 'Stability AI',
      params: '8B',
      license: { name: 'Stability AI Community', commercial: 'restricted' },
      needMb: 22_000,
      bytes: 17 * 1024 ** 3,
      rank: 3,
      date: '2024-10-22',
    },
    3,
  ),
];

const laterEntries = (): EntryMeta[] => [
  entry(
    'hidream-i1',
    {
      label: 'HiDream-I1',
      maker: 'HiDream.ai',
      params: '17B',
      license: { name: 'MIT', commercial: 'yes' },
      needMb: 60_000,
      bytes: 47 * 1024 ** 3,
      rank: 4,
      date: '2025-04-08',
    },
    4,
  ),
  entry(
    'anima',
    {
      label: 'Anima',
      maker: 'Circlestone Labs',
      params: '2B',
      license: { name: 'CircleStone Non-Commercial', commercial: 'outputs' },
      needMb: 5000,
      bytes: 4 * 1024 ** 3,
      rank: 5,
      date: '2026-02-12',
    },
    5,
  ),
  entry(
    'qwen-image-2.1',
    {
      label: 'Qwen-Image 2.1',
      maker: 'Qwen',
      params: '20B',
      license: { name: 'Apache 2.0', commercial: 'yes' },
      needMb: 18_000,
      rank: 6,
      date: '2026-06-03',
      card: 'Qwen/Qwen-Image-2.1',
      modes: ['t2i', 'edit', 'ref', 'img2img'],
      source: 'adapter',
    },
    6,
  ),
];

/** An empty catalog on a PC with no GPU reading: what a studio with no template entries would answer. */
export const emptyCatalog = (): DiffusionCatalogState => ({
  entries: [],
  gpuTotalMb: null,
  ramMb: null,
  readmes: {},
  fetch: { state: 'fresh' },
  recommended: {},
});

/** The manifest's recommended values of Qwen-Image 2.1 (the model of `models.list` in the double, so its «Параметри» have ranges). */
const QWEN_RECOMMENDED: ModelParams = {
  cfg: 1,
  sampler: 'euler',
  scheduler: 'simple',
  profiles: {
    sketch: { steps: 20, longSide: 768 },
    standard: { steps: 25, longSide: 1024 },
    detail: { steps: 36, longSide: 2048 },
  },
};

/** The demo catalog on a 12 GB card with 64 GB of RAM. */
export const demoCatalog = (): DiffusionCatalogState => ({
  ...emptyCatalog(),
  entries: demoEntries(),
  gpuTotalMb: 12 * 1024,
  ramMb: 64 * 1024,
  recommended: { 'qwen-image-2.1': QWEN_RECOMMENDED },
});

/** The size classes of a `params` text («12B», «600M»), as core's `sizeClass` cuts them. */
function sizeClassOf(params: string | undefined): string | undefined {
  const billions = params === undefined ? Number.NaN : Number.parseFloat(params);
  if (Number.isNaN(billions)) {
    return undefined;
  }
  const bounds = [2.5, 5, 10, 16, 40];
  const at = bounds.findIndex((bound) => billions < bound);
  return SIZE_CLASSES[at === -1 ? SIZE_CLASSES.length - 1 : at];
}

/** The chosen files of a model: the variant that is `chosen` of a role, or the role's only file. */
function chosenFiles(target: ModelTargetFiles) {
  return target.files.filter((file) => file.variant === undefined || file.variant.chosen);
}

/** A row's fixed facts without the fallback size. */
function withoutBytes(meta: EntryMeta): Omit<EntryMeta, 'bytes'> {
  const rest: Partial<EntryMeta> = { ...meta };
  delete rest.bytes;
  return rest as Omit<EntryMeta, 'bytes'>;
}

/** How much of a model’s chosen set there is, how much of it is not on disk and what that makes of its state. */
function presenceOf(
  files: readonly ModelFileInfo[],
  fallback: number,
): Pick<DiffusionEntry, 'bytes' | 'missingBytes' | 'installed'> {
  if (files.length === 0) {
    return { bytes: fallback, missingBytes: fallback, installed: 'none' };
  }
  const bytes = files.reduce((sum, one) => sum + one.bytes, 0);
  const missing = files
    .filter((one) => one.status.state !== 'present')
    .reduce((sum, one) => sum + one.bytes, 0);
  const running = files.some((one) => one.download !== undefined);
  const installed =
    missing === 0 ? 'complete' : running ? 'downloading' : missing < bytes ? 'partial' : 'none';
  return { bytes, missingBytes: missing, installed };
}

/** The rows the studio would answer, derived from the fixed facts and the file listing of each model that has one. */
export function entriesOf(
  state: DiffusionCatalogState,
  targets: readonly ModelTargetFiles[],
): DiffusionEntry[] {
  return state.entries.map((meta) => {
    const target = targets.find((one) => one.id === meta.id);
    return {
      ...withoutBytes(meta),
      ...presenceOf(target === undefined ? [] : chosenFiles(target), meta.bytes ?? 0),
      fit: fitTier({ needMb: meta.needMb, gpuTotalMb: state.gpuTotalMb, ramTotalMb: state.ramMb }),
    };
  });
}

/** Whether a row passes the memory select: `vram` the green ones, `vram-ram` green and yellow, `all` every row; an unknown fit passes every option. */
function passesMemory(row: DiffusionEntry, option: string): boolean {
  if (row.fit === 'unknown' || option === 'all') {
    return true;
  }
  return option === 'vram' ? row.fit === 'full' : row.fit !== 'none';
}

/** The value(s) a row has for a multi field. */
function valuesOf(row: DiffusionEntry, field: string): string[] {
  switch (field) {
    case 'maker':
      return [row.maker];
    case 'license':
      return [row.license.commercial];
    case 'size': {
      const one = sizeClassOf(row.params);
      return one === undefined ? [] : [one];
    }
    default:
      return [];
  }
}

/** Whether a row passes every field of `filters` but `except`; a single field absent reads its default. */
function passes(row: DiffusionEntry, filters: Filters, except?: string): boolean {
  return DIFFUSION_FIELDS.every((field) => {
    if (field.id === except) {
      return true;
    }
    const chosen = filters[field.id];
    if (field.kind === 'single') {
      return passesMemory(row, typeof chosen === 'string' ? chosen : field.default);
    }
    return (
      !Array.isArray(chosen) ||
      chosen.length === 0 ||
      valuesOf(row, field.id).some((one) => chosen.includes(one))
    );
  });
}

const matchesText = (row: DiffusionEntry, narrow: string): boolean => {
  const needle = foldText(narrow);
  return (
    needle === '' ||
    foldText(`${row.label}${row.id}${row.maker}${row.params ?? ''}`).includes(needle)
  );
};

/** The reading the fits were judged with, as every answer carries it. */
const readingOf = (state: DiffusionCatalogState): Pick<DiffusionDetail, 'gpu' | 'ramMb'> => ({
  gpu: state.gpuTotalMb === null ? null : { totalMb: state.gpuTotalMb },
  ramMb: state.ramMb,
});
/**
 * What the studio answers to a `models.catalog` page: the rows cut by the filters and the narrowing text, sorted (`popular` by rank, `new` newest first), then
 * `limit` rows from `cursor`, with `total` and `next`. A small copy of core's rules for the double: the real ones are tested in core.
 */
export function catalogPage(
  state: DiffusionCatalogState,
  targets: readonly ModelTargetFiles[],
  input: Partial<DiffusionCatalogInput>,
): DiffusionCatalog {
  const { sort = 'popular', narrow = '', cursor = 0, limit = 50 } = input;
  const filters = (input.filters ?? {}) as Filters;
  const listed = entriesOf(state, targets).filter(
    (row) => (input.installed !== true || row.installed === 'complete') && matchesText(row, narrow),
  );
  const rows = listed
    .filter((row) => passes(row, filters))
    .toSorted((a, b) =>
      sort === 'new' ? (b.date ?? '').localeCompare(a.date ?? '') : a.rank - b.rank,
    );
  return {
    ...readingOf(state),
    templates: { version: '0.11.82' },
    items: rows.slice(cursor, cursor + limit),
    total: rows.length,
    next: cursor + limit < rows.length ? cursor + limit : null,
    hidden: listed.length - rows.length,
  };
}

/** The counts of one multi field: the values with how many rows have each, the commonest `FACETS_SHOWN` or all of them. */
function multiFacet(field: string, counted: readonly DiffusionEntry[], all: boolean): Facet {
  const counts = new Map<string, number>();
  for (const row of counted) {
    for (const value of valuesOf(row, field)) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  const sorted = [...counts].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const shown = all ? sorted : sorted.slice(0, FACETS_SHOWN);
  return {
    field,
    kind: 'multi',
    values: shown.map(([value, count]) => ({ value, count })),
    more: sorted.length - shown.length,
  };
}

/** The counts of the popover: per field, the values with how many rows have each with every OTHER field applied (a multi field lists the commonest `FACETS_SHOWN`, or all with `all`). */
export function catalogFacets(
  state: DiffusionCatalogState,
  targets: readonly ModelTargetFiles[],
  input: Partial<DiffusionFacetsInput>,
): Facet[] {
  const { narrow = '', field: only, all = false } = input;
  const filters = (input.filters ?? {}) as Filters;
  const rows = entriesOf(state, targets).filter(
    (row) => (input.installed !== true || row.installed === 'complete') && matchesText(row, narrow),
  );
  return DIFFUSION_FIELDS.filter((one) => only === undefined || one.id === only)
    .filter((one) => one.id !== 'memory' || state.gpuTotalMb !== null)
    .map((field): Facet => {
      const counted = rows.filter((row) => passes(row, filters, field.id));
      return field.kind === 'single'
        ? {
            field: field.id,
            kind: 'single',
            values: field.options.map((option) => ({
              value: option,
              count: counted.filter((row) => passesMemory(row, option)).length,
            })),
            more: 0,
          }
        : multiFacet(field.id, counted, all);
    });
}

/** The values `effective` takes: the recommendation with the user's departures laid over it, a profile at a time. */
function mergeParams(recommended: ModelParams, overrides: ModelParams): ModelParams {
  const profiles = { ...recommended.profiles };
  for (const [name, values] of Object.entries(overrides.profiles ?? {})) {
    profiles[name] = { ...profiles[name], ...values };
  }
  return { ...recommended, ...overrides, profiles };
}

/** A card repo's pictures: two to a model (past the row's thumbnail). */
const picturesOf = (n: number) =>
  [
    { thumb: imagePath(100 + n), original: `https://huggingface.co/pic-${String(n)}-a.webp` },
    {
      thumb: imagePath(200 + n),
      original: `https://huggingface.co/pic-${String(n)}-b.webp`,
      prompt: 'a lighthouse at dusk',
    },
  ] as const;

/** What the studio answers to `models.detail` for the model `id`; undefined for a model the catalog does not list. */
export function detailOf(
  state: DiffusionCatalogState,
  targets: readonly ModelTargetFiles[],
  id: string,
  overrides: ModelParams,
): DiffusionDetail | undefined {
  const row = entriesOf(state, targets).find((one) => one.id === id);
  if (row === undefined) {
    return undefined;
  }
  const recommended = state.recommended[id] ?? {};
  const offline = state.fetch.state !== 'fresh';
  return {
    ...row,
    description: `${row.label}: a text-to-image model from ${row.maker}.`,
    readme: offline ? '' : (state.readmes[id] ?? `# ${row.label}\n\nThe card of ${row.label}.`),
    document: docOf(
      `${row.label}: a text-to-image model from ${row.maker}.`,
      ...(offline ? [] : [state.readmes[id] ?? `The card of ${row.label}.`]),
    ),
    images: offline ? [] : [...picturesOf(state.entries.findIndex((one) => one.id === id) + 1)],
    fetch: state.fetch,
    ...readingOf(state),
    recommended,
    overrides,
    effective: mergeParams(recommended, overrides),
  };
}

/** `count` synthetic models `bulk-000`… (green, one maker, the rank their number), to fill pages. */
export const bulkEntries = (count: number): EntryMeta[] =>
  Array.from({ length: count }, (_, at) =>
    entry(
      `bulk-${String(at).padStart(3, '0')}`,
      {
        label: `Bulk model ${String(at).padStart(3, '0')}`,
        maker: 'Bulk Labs',
        params: '4B',
        license: { name: 'MIT', commercial: 'yes' },
        needMb: 4000,
        bytes: 3 * 1024 ** 3,
        rank: at,
      },
      at + 1,
    ),
  );
