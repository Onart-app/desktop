import { catalogRow, isCatalogManifest, unbuiltRow } from '../domain/catalog-row.ts';

import type {
  CatalogManifest,
  FilePresence,
  MemoryBudget,
  UnbuiltTemplate,
} from '../domain/catalog-row.ts';
import type { DiffusionHub } from './hub.ts';
import type { RoleVariants } from '../domain/need.ts';
import type { MemoryProbe } from '../../system/index.ts';
import type {
  DiffusionCatalog,
  DiffusionEntry,
  DiffusionLocal,
  HubFetchState,
  HubImagePath,
  Manifest,
  ModelId,
} from '@onart/contracts';

/** What the rows of the catalog are made from; the catalog, its facets and the card all take the same. */
export interface DiffusionRowsDeps {
  /**
   * The registered models' manifests as the adapters wrote them (the recommended values, never the user's `models.params` overlay:
   * the card shows both). Read at each call; only those with a `catalog` block are rows.
   */
  manifests: () => readonly Manifest[];
  /** Which files of the model are on this PC (by name and size, x10) or queued; a model with no entry has none. */
  presence: (manifest: CatalogManifest) => Promise<readonly FilePresence[]>;
  /**
   * The files each model loads: the user's explicit choices over `fitDefaultVariants` (ONE function of the server, so the row's
   * download, the files view and the next job agree).
   */
  chosen: (manifest: CatalogManifest) => RoleVariants;
  /**
   * The GPU memory the models are judged against, in MiB, read at each call: the studio's budget (`ReadHardware.budgetMb`), which
   * keeps the last good reading (a null reading never flips a row); null while the PC has none to judge by.
   */
  budgetMb: () => Promise<number | null>;
  /** The PC's RAM, the spill room of a model that does not fit the GPU. */
  memory: MemoryProbe;
  /** The committed thumbnail's `/hub/images/<key>` path of a model, when it has one registered. */
  thumb?: (id: ModelId) => HubImagePath | undefined;
  /**
   * The templates of the index the studio could not build into models, read at each call: they are listed after the built models with
   * their reason (`unbuilt`) and no files. A template whose id a built model carries is not listed twice.
   */
  unbuilt?: () => readonly UnbuiltTemplate[];
  /** The version of the templates index the catalog was last built from, read at each call; the pinned one when absent. */
  templatesVersion?: () => string;
  /** What the row of a runnable model file of the user's own says of its file, read at each call; `undefined` for any other model. */
  localOf?: (id: ModelId) => DiffusionLocal | undefined;
  /**
   * Whether a finished frame was ever made here with a model installed from Hugging Face, read at each call; `undefined` for any other model
   * (an index entry never carries the mark, a file of his own says it in `localOf`).
   */
  verifiedOf?: (id: ModelId) => boolean | undefined;
  /** The Hugging Face door: its repos stand beside the index's models (what runs or can be chosen), or, in a wide search, alone. */
  hub?: DiffusionHub;
}

/** Every row of the catalog, the memory they were judged against and, where the studio has the Hugging Face door, how fresh its list is. */
export interface DiffusionRows {
  readonly rows: readonly DiffusionEntry[];
  readonly budget: MemoryBudget;
  readonly fetch?: HubFetchState;
}

/**
 * The rows on demand; the catalog, the facets and the card share one so they judge against the same last good GPU reading. With `search`
 * the rows are what Hugging Face finds for the text (a repo an index entry names is that entry's own row).
 */
export type RowsSource = (search?: string) => Promise<DiffusionRows>;

/** The memory this PC offers the rows, read now: the studio's GPU budget, `null` while the PC has none to judge by, and the RAM. */
export async function memoryBudget(
  deps: Pick<DiffusionRowsDeps, 'budgetMb' | 'memory'>,
): Promise<MemoryBudget> {
  const ram = deps.memory.read();
  return {
    gpuTotalMb: await deps.budgetMb(),
    ramTotalMb: ram !== null && ram.totalMb > 0 ? ram.totalMb : null,
  };
}

/**
 * Builds the rows on demand: `() => rows`. The GPU memory the rows are judged with is the studio's budget, `null` while the PC has
 * none to judge by (no reading yet, the processor build): no row is marked then.
 */
export function makeDiffusionRows(deps: DiffusionRowsDeps): RowsSource {
  return async (search) => {
    // the rows of what cannot run are read BEFORE the models: a file that becomes a model meanwhile is then in both (the built row wins),
    // never in neither
    const unbuilt = deps.unbuilt?.() ?? [];
    const budget = await memoryBudget(deps);
    const rows = await Promise.all(
      deps
        .manifests()
        .filter(isCatalogManifest)
        .map(async (manifest) => {
          const row = catalogRow(
            manifest,
            await deps.presence(manifest),
            budget,
            deps.chosen(manifest),
          );
          const thumb = deps.thumb?.(manifest.id);
          const local = deps.localOf?.(manifest.id);
          const verified = deps.verifiedOf?.(manifest.id);
          return {
            ...row,
            ...(thumb === undefined ? {} : { thumb }),
            ...(local === undefined ? {} : { local }),
            ...(verified === undefined ? {} : { verified }),
          };
        }),
    );
    const own = [...withSuggested(rows), ...unbuiltRows(deps, unbuilt, rows)];
    if (deps.hub === undefined) {
      return { rows: own, budget };
    }
    const hub = await deps.hub.rows({ search, budget });
    return { rows: withHub(own, hub.rows, search !== undefined), budget, fetch: hub.fetch };
  };
}

/**
 * The index's rows and the Hugging Face repos beside them: a repo an index entry names as its card is that entry's row (the entry is the better
 * one) and is never listed twice. In a wide `search` the list is the repos alone, each of those the entry stands for.
 */
function withHub(
  own: readonly DiffusionEntry[],
  hub: readonly DiffusionEntry[],
  search: boolean,
): readonly DiffusionEntry[] {
  const named = new Map(
    own.flatMap((row) => (row.card === undefined ? [] : [[row.card.toLowerCase(), row] as const])),
  );
  const entryOf = (row: DiffusionEntry): DiffusionEntry | undefined =>
    named.get((row.hub?.repo ?? '').toLowerCase());
  return search
    ? hub.map((row) => entryOf(row) ?? row)
    : [...own, ...hub.filter((row) => entryOf(row) === undefined)];
}

/** The rows of the templates that did not build, with a picture where one is registered; those a built model already carries are left out. */
function unbuiltRows(
  deps: DiffusionRowsDeps,
  unbuilt: readonly UnbuiltTemplate[],
  built: readonly DiffusionEntry[],
): readonly DiffusionEntry[] {
  const taken = new Set(built.map((row) => row.id));
  // the files of his own that cannot run stand before the templates that did not build
  return [
    ...unbuilt.filter(({ local }) => local !== undefined),
    ...unbuilt.filter(({ local }) => local === undefined),
  ]
    .filter((template) => template.id !== '' && !taken.has(template.id))
    .map((template, place) => {
      const row = unbuiltRow(template, place);
      const thumb = deps.thumb?.(row.id);
      return thumb === undefined ? row : { ...row, thumb };
    });
}

/**
 * The rows with the studio's pick marked as `suggested`: the catalog's own starter where it can run here (it fits the GPU, or with the RAM's
 * help), else the first row in the catalog's rank whose chosen set fits the GPU; none without a reading.
 */
function withSuggested(rows: readonly DiffusionEntry[]): readonly DiffusionEntry[] {
  const runs = (row: DiffusionEntry): boolean => row.fit === 'full' || row.fit === 'partial';
  const pick =
    rows.find((row) => row.starter === true && runs(row)) ??
    rows
      .filter((row) => row.fit === 'full')
      .toSorted((a, b) => a.rank - b.rank || a.id.localeCompare(b.id))[0];
  return pick === undefined
    ? rows
    : rows.map((row) => (row === pick ? { ...row, suggested: true as const } : row));
}

/** The reading the rows were judged with as an answer carries it (`gpu` and `ramMb`, null with none): the list's page and a model's page draw their fit card from it. */
export const readingOf = (budget: MemoryBudget): Pick<DiffusionCatalog, 'gpu' | 'ramMb'> => ({
  gpu: budget.gpuTotalMb === null ? null : { totalMb: budget.gpuTotalMb },
  ramMb: budget.ramTotalMb,
});
