import { HELPER_FOR_ANY } from '@onart/contracts';

import { providerField, timeOf } from '../../hub/index.ts';
import { KIND_ORDER } from './kinds.ts';

import type { FacetField } from '../../hub/index.ts';
import type { HelperRow, HelperSort, LicenseCommercial } from '@onart/contracts';

// The order of the rows and the filter fields of the catalog: kinds one after another, the short lists first; inside a kind the
// crown, what is installed and what the licence allows come before the rest. A recommendation arranges; it decides nothing.

/** How much a licence class lets the user use the model, best first: unknown after the permissive ones, the restricted last. */
const LICENSE_RANK: Readonly<Record<LicenseCommercial | 'none', number>> = {
  yes: 0,
  outputs: 1,
  unknown: 2,
  none: 2,
  restricted: 3,
  no: 4,
};

/** The rank a row sorts by in the studio's order: crown, installed, installable, licence, then (the caller's tie-break) the name. */
const recommendedRank = (row: HelperRow): number[] => [
  row.advised ? 0 : 1,
  row.crown ? 0 : 1,
  row.state.state === 'present' ? 0 : 1,
  row.reason === undefined ? 0 : 1,
  LICENSE_RANK[row.licenseClass ?? 'none'],
];

const compareRanks = (a: readonly number[], b: readonly number[]): number =>
  a.map((rank, at) => rank - (b[at] ?? 0)).find((diff) => diff !== 0) ?? 0;

const byName = (a: HelperRow, b: HelperRow): number => a.name.localeCompare(b.name, 'en');

/** The comparison of two rows of one kind under `sort`. */
const comparators: Readonly<Record<HelperSort, (a: HelperRow, b: HelperRow) => number>> = {
  recommended: (a, b) => compareRanks(recommendedRank(a), recommendedRank(b)) || byName(a, b),
  name: byName,
  new: (a, b) => timeOf(b.date) - timeOf(a.date) || byName(a, b),
  size: (a, b) => (b.bytes ?? 0) - (a.bytes ?? 0) || byName(a, b),
};

/** The rows with the kinds in their order and each kind's rows in `sort` order. */
export const arrangeRows = (rows: readonly HelperRow[], sort: HelperSort): HelperRow[] =>
  KIND_ORDER.flatMap((kind) => rows.filter((row) => row.kind === kind).toSorted(comparators[sort]));

/** The text the narrowing compares: the name, the author and the file. */
export const rowText = (row: HelperRow): string => `${row.name} ${row.author ?? ''} ${row.file}`;

/** The filter fields of the catalog, mirroring `HELPER_FIELDS`: each is multi, a row counted once under each of its values. */
export const HELPER_FACET_FIELDS: readonly FacetField<HelperRow>[] = [
  { id: 'kind', kind: 'multi', values: (row) => [row.kind] },
  { id: 'license', kind: 'multi', values: (row) => [row.licenseClass ?? 'unknown'] },
  {
    id: 'scale',
    kind: 'multi',
    values: (row) => (row.scale === undefined ? [] : [String(row.scale)]),
  },
  {
    id: 'architecture',
    kind: 'multi',
    values: (row) => (row.architecture === undefined ? [] : [row.architecture]),
  },
  { id: 'tag', kind: 'multi', values: (row) => row.tags },
  providerField((row: HelperRow) => row.provider),
  {
    id: 'for',
    kind: 'multi',
    values: (row) =>
      row.fits === undefined || row.fits.length === 0
        ? []
        : [HELPER_FOR_ANY, ...row.fits.map((model) => model.id)],
  },
];
