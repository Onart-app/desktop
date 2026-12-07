// The filter fields of the «LoRA» catalog over its list rows: the ids, kinds, options and defaults of contracts'
// `LORA_FIELDS`, judged on a `HubRepo` and what the build of the list knows besides it. The kit's `matchFilters` / `countFacets` do the rest.

import { adultField, providerField } from '../../hub/index.ts';

import type { FacetField } from '../../hub/index.ts';
import type { HubRepo } from '@onart/contracts';

/** What the build of the list knows of a repo that its row does not carry. */
export interface LoraRowMeta {
  /** The hub base model the repo was listed under (the first, when several list it); for a local file the base its header names, `''` for none. */
  readonly base: string;
  /** Whether the repo's card, its cached README or its examples name trigger words. */
  readonly triggers: boolean;
  /** Whether the file did not come from Hugging Face (a file of the user's own, no origin repo). */
  readonly own: boolean;
}

/** The words the narrowing compares a row with: its name, author and id. */
export const loraText = (repo: HubRepo): string => `${repo.name}${repo.author}${repo.repo}`;

/**
 * Whether every file of the row that the header has judged is for another model (a row not read yet, or with an unchecked file, is not);
 * a file of the user's own the hub does not know is for another model when its header says so.
 */
const isForAnotherModel = (repo: HubRepo): boolean =>
  repo.local !== undefined
    ? repo.local.compatibility === 'incompatible'
    : repo.files !== undefined &&
      repo.files.length > 0 &&
      repo.files.every((file) => file.compatibility === 'incompatible');

/**
 * The filter fields of the «LoRA» catalog, in the order and with the ids, kinds, options and defaults of contracts' `LORA_FIELDS` (a test
 * keeps the two equal): `adult` (the community's 18+ mark; default `show`), `compat` (`compatible` hides the repos whose every checked file
 * is for another model; `unchecked` passes), `author` (the id prefix), `base` (the hub base the repo is listed under), `license` and
 * `triggers` (`has`: the repo names trigger words) and `origin` (`own`: the files that did not come from Hugging Face). `metaOf` answers for a repo id what the build knows besides the row.
 */
export function loraFields(
  metaOf: (repo: string) => LoraRowMeta | undefined,
): readonly FacetField<HubRepo>[] {
  return [
    adultField((repo: HubRepo) => repo.nsfw, 'show'),
    {
      id: 'compat',
      kind: 'single',
      options: [
        { id: 'compatible', test: (repo) => !isForAnotherModel(repo) },
        { id: 'any', test: () => true },
      ],
      default: 'compatible',
    },
    { id: 'author', kind: 'multi', values: (repo) => [repo.author] },
    {
      id: 'base',
      kind: 'multi',
      values: (repo) => {
        const base = metaOf(repo.repo)?.base;
        return base === undefined || base === '' ? [] : [base];
      },
    },
    {
      id: 'license',
      kind: 'multi',
      values: (repo) => (repo.license === undefined ? [] : [repo.license]),
    },
    {
      id: 'triggers',
      kind: 'single',
      options: [
        { id: 'any', test: () => true },
        { id: 'has', test: (repo) => metaOf(repo.repo)?.triggers === true },
      ],
      default: 'any',
    },
    {
      id: 'origin',
      kind: 'single',
      options: [
        { id: 'any', test: () => true },
        { id: 'own', test: (repo) => metaOf(repo.repo)?.own === true },
      ],
      default: 'any',
    },
    providerField((repo: HubRepo) => repo.provider),
  ];
}
