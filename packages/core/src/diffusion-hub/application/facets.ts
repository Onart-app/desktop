import { DiffusionFacetsInputSchema } from '@onart/contracts';

import {
  adultField,
  billionsOf,
  countFacets,
  memoryField,
  providerField,
  sizeClass,
} from '../../hub/index.ts';
import { makeDiffusionRows } from './rows.ts';

import type { DiffusionRowsDeps, RowsSource } from './rows.ts';
import type { FacetField } from '../../hub/index.ts';
import type { DiffusionEntry, DiffusionFacetsInput, Facet } from '@onart/contracts';

/**
 * The filter fields of the «Дифузія» catalog over its rows, in the order and with the ids, kinds, options and defaults of contracts'
 * `DIFFUSION_FIELDS` (a test keeps the two equal): `memory` judged by the row's `fit`, `adult` (the community's 18+ mark of a Hugging Face repo), `maker`, `license` (the `commercial` word) and
 * `size` (the class of `params`; a row with no figure has none and matches no size filter).
 */
export const DIFFUSION_CORE_FIELDS: readonly FacetField<DiffusionEntry>[] = [
  memoryField((row: DiffusionEntry) => row.fit),
  adultField((row: DiffusionEntry) => row.hub?.adult === true, 'hide'),
  { id: 'maker', kind: 'multi', values: (row) => [row.maker] },
  { id: 'license', kind: 'multi', values: (row) => [row.license.commercial] },
  {
    id: 'size',
    kind: 'multi',
    values: (row) => {
      const billions = billionsOf(row.params);
      return billions === undefined ? [] : [sizeClass(billions)];
    },
  },
  providerField((row: DiffusionEntry) => row.provider),
];

/** Whether the row's chosen set is whole on this PC: a partial or queued download is not installed («Лише встановлені»). */
export const isInstalled = (row: DiffusionEntry): boolean => row.installed === 'complete';

/** The text the narrowing compares a row with: its name, id, maker and size, and a Hugging Face repo's own id. */
export const diffusionText = (row: DiffusionEntry): string =>
  `${row.label} ${row.id} ${row.maker} ${row.params ?? ''}${row.hub === undefined ? '' : ` ${row.hub.repo}`}`;

/** Answers `models.catalogFacets`. */
export type DiffusionFacets = (input: DiffusionFacetsInput) => Promise<Facet[]>;

/**
 * Builds `models.catalogFacets`: the counts of each field over the catalog's rows (`countFacets`), in the field order; with `installed` only over the rows whose chosen set is whole on disk. With no
 * GPU reading every row's fit is `unknown`, the memory select would filter nothing, so the `memory` facet is left out.
 */
export function makeDiffusionFacets(
  deps: DiffusionRowsDeps,
  build: RowsSource = makeDiffusionRows(deps),
): DiffusionFacets {
  return async (input) => {
    const { search, filters, narrow, field, all, installed } =
      DiffusionFacetsInputSchema.parse(input);
    const { rows: every, budget } = await build(search);
    const rows = installed ? every.filter(isInstalled) : every;
    const query = { filters, narrow, text: diffusionText };
    const facets = countFacets(rows, query, DIFFUSION_CORE_FIELDS, { field, all });
    return budget.gpuTotalMb === null ? facets.filter((facet) => facet.field !== 'memory') : facets;
  };
}
