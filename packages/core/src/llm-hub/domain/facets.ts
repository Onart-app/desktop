// The filter fields of the «LLM» catalog over its list rows: the ids, kinds, options and defaults of contracts'
// `LLM_FIELDS`, judged on an `LlmHubRepo` and what the build of the list knows besides it. The hub kit's `matchFilters` / `countFacets` do the rest.

import { billionsOf, memoryField, providerField, sizeClass } from '../../hub/index.ts';

import type { FacetField } from '../../hub/index.ts';
import type { LlmHubRepo } from '@onart/contracts';

/** What the build of the list knows of a repo that its row does not carry. */
export interface LlmRowMeta {
  /** Who made the model (`makerOf`). */
  readonly maker: string;
  /** The model's family (`familyOf`); `undefined` until an architecture is known. */
  readonly family: string | undefined;
  /** The quant labels the repo offers; empty until its detail is read. */
  readonly quants: readonly string[];
}

/** The words the narrowing compares a row with: its name, author and id. */
export const llmText = (repo: LlmHubRepo): string => `${repo.name}${repo.author}${repo.repo}`;

/** The least context length, in tokens, each `context` option asks for. */
const CONTEXT_LEAST: Readonly<Record<string, number>> = {
  '8k': 8192,
  '32k': 32_768,
  '128k': 131_072,
};

/** An optional value as a list of values: none when it is absent. */
const listed = (value: string | undefined): readonly string[] =>
  value === undefined ? [] : [value];

/**
 * The filter fields of the «LLM» catalog, in the order and with the ids, kinds, options and defaults of contracts' `LLM_FIELDS` (a test keeps
 * the two equal): `memory` (the fit of the recommended or smallest quant; `vram-ram`, the default, is «Підтримуються»), `maker`, `family`,
 * `author` (the id prefix), `quant`, `size` (the class of the parameter count; a row with no figure matches no size), `context` (the least
 * context length; a row with none passes only `any`), `vision` (has a projector) and `license`. `metaOf` answers for a repo id what the build knows besides the row.
 */
export function llmFields(
  metaOf: (repo: string) => LlmRowMeta | undefined,
): readonly FacetField<LlmHubRepo>[] {
  return [
    memoryField((repo: LlmHubRepo) => repo.fit),
    { id: 'maker', kind: 'multi', values: (repo) => listed(metaOf(repo.repo)?.maker) },
    { id: 'family', kind: 'multi', values: (repo) => listed(metaOf(repo.repo)?.family) },
    { id: 'author', kind: 'multi', values: (repo) => [repo.author] },
    { id: 'quant', kind: 'multi', values: (repo) => metaOf(repo.repo)?.quants ?? [] },
    {
      id: 'size',
      kind: 'multi',
      values: (repo) => {
        const billions = billionsOf(repo.params);
        return billions === undefined ? [] : [sizeClass(billions)];
      },
    },
    {
      id: 'context',
      kind: 'single',
      options: [
        { id: 'any', test: () => true },
        ...Object.entries(CONTEXT_LEAST).map(([id, least]) => ({
          id,
          test: (repo: LlmHubRepo) => (repo.contextMax ?? 0) >= least,
        })),
      ],
      default: 'any',
    },
    {
      id: 'vision',
      kind: 'single',
      options: [
        { id: 'any', test: () => true },
        { id: 'yes', test: (repo) => repo.vision === true },
      ],
      default: 'any',
    },
    { id: 'license', kind: 'multi', values: (repo) => listed(repo.license) },
    providerField((repo: LlmHubRepo) => repo.provider),
  ];
}
