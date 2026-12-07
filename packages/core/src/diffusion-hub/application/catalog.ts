import { COMFY_TEMPLATES_VERSION, DiffusionCatalogInputSchema } from '@onart/contracts';

import { hiddenCount, matchFilters, matchesNarrow, pageOf, timeOf } from '../../hub/index.ts';
import { DIFFUSION_CORE_FIELDS, diffusionText, isInstalled } from './facets.ts';
import { makeDiffusionRows, readingOf } from './rows.ts';

import type { DiffusionRowsDeps, RowsSource } from './rows.ts';
import type {
  DiffusionCatalog,
  DiffusionCatalogInput,
  DiffusionEntry,
  DiffusionSort,
  FitTier,
} from '@onart/contracts';

/** Answers `models.catalog`: one page of the arranged rows. */
export type DiffusionCatalogUseCase = (input: DiffusionCatalogInput) => Promise<DiffusionCatalog>;

/** What fits comes first; a model that cannot be judged (no GPU reading) still stands before one that does not fit. */
const FIT_ORDER: readonly FitTier[] = ['full', 'partial', 'unknown', 'none'];

/** A template that did not build stands below every model that can be used, however new it is (its rank already says so in `popular`). */
const unbuiltLast = (a: DiffusionEntry, b: DiffusionEntry): number =>
  Number(a.unbuilt !== undefined) - Number(b.unbuilt !== undefined);

/** The orders of `models.catalog`; every one ends in the model id so a page never repeats or skips a row between calls. */
const ORDER: Readonly<Record<DiffusionSort, (a: DiffusionEntry, b: DiffusionEntry) => number>> = {
  popular: (a, b) => a.rank - b.rank || a.id.localeCompare(b.id),
  new: (a, b) =>
    unbuiltLast(a, b) ||
    timeOf(b.date) - timeOf(a.date) ||
    a.rank - b.rank ||
    a.id.localeCompare(b.id),
  recommended: (a, b) =>
    unbuiltLast(a, b) ||
    FIT_ORDER.indexOf(a.fit) - FIT_ORDER.indexOf(b.fit) ||
    a.rank - b.rank ||
    a.id.localeCompare(b.id),
};

/**
 * Builds `models.catalog`: the rows of the registered catalog models, kept by `matchFilters` over
 * `filters` (the memory select, maker, licence, size) and the `narrow` text (and, with `installed`, only the rows whose chosen set is whole on disk), ordered by `sort` (`popular` = the catalog's rank, `new` =
 * the newest date) and cut with the shared `pageOf`. The catalog is local data: nothing is fetched. `gpu` and `ramMb` are what the
 * rows were judged against, the GPU the last good reading.
 */
export function makeDiffusionCatalog(
  deps: DiffusionRowsDeps,
  build: RowsSource = makeDiffusionRows(deps),
): DiffusionCatalogUseCase {
  return async (input) => {
    const query = DiffusionCatalogInputSchema.parse(input);
    const { rows, budget, fetch } = await build(query.search);
    const listed = query.installed ? rows.filter(isInstalled) : rows;
    const arranged = listed
      .filter(
        (row) =>
          matchFilters(row, query.filters, DIFFUSION_CORE_FIELDS) &&
          matchesNarrow(diffusionText(row), query.narrow),
      )
      .toSorted(ORDER[query.sort]);
    const page = pageOf(
      arranged,
      query.cursor,
      query.limit,
      hiddenCount(listed, diffusionText, query.narrow, arranged.length),
    );
    // only the rows the user is looking at (the pages loaded so far) are read from Hugging Face: their files, headers and sizes are
    // filled in the background, and the rows of a view he left are dropped from the reader's queue
    deps.hub?.fill(
      arranged
        .slice(0, page.next ?? arranged.length)
        .flatMap((row) => (row.hub?.state === 'pending' ? [row.hub.repo] : [])),
    );
    return {
      ...readingOf(budget),
      templates: { version: deps.templatesVersion?.() ?? COMFY_TEMPLATES_VERSION },
      ...(fetch === undefined ? {} : { fetch }),
      items: [...page.items],
      // what can be used: the rows of templates the studio cannot build yet follow them in every order, listed but not counted; a Hugging Face
      // repo is counted whatever it comes to, for a search lists those that cannot run and says how many it found
      total: arranged.filter((row) => row.unbuilt === undefined || row.hub !== undefined).length,
      next: page.next,
      hidden: page.hidden,
    };
  };
}
