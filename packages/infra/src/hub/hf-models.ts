import { AppError } from '@onart/contracts';

import { makePagedLister, modelsListUrl } from './hf-list.ts';
import { repoFromListItem } from './hf-schemas.ts';

import type { HfHttp } from './hf-http.ts';
import type { HelperHubClient, HubRepoRaw } from '@onart/core';

/** Repos one list page holds (`limit=`). */
const PAGE_SIZE = 100;

/** Pages a list follows at most, however large the window. */
const MAX_PAGES = 5;

/** The longest search text sent. */
const MAX_SEARCH = 100;

const OWNER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
/** A tag: a word or a model-tree relation naming a repo (`base_model:finetune:<owner>/<repo>`). */
const TAG = /^[\w.:/-]{1,128}$/;

type ModelQuery = Parameters<HelperHubClient['listModels']>[0];

/** Whether each text the query gives is well formed (a tag, an owner, a non-empty search of a bounded length). */
const wellFormed = ({ filter, author, search }: ModelQuery): boolean =>
  (filter === undefined || TAG.test(filter)) &&
  (author === undefined || OWNER.test(author)) &&
  (search === undefined || (search.trim() !== '' && search.length <= MAX_SEARCH));

/**
 * The query, checked.
 * @throws {AppError} `INVALID_INPUT` for a query that names no tag, author or search, a window that is no positive whole number, or a
 * text that is not well formed.
 */
function checkedQuery(query: ModelQuery): ModelQuery {
  const { filter, author, search, limit } = query;
  if (filter === undefined && author === undefined && search === undefined) {
    throw new AppError('INVALID_INPUT', 'A model list asks for a tag, an author or a search');
  }
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) {
    throw new AppError('INVALID_INPUT', 'The window of a model list is a positive whole number');
  }
  if (!wellFormed(query)) {
    throw new AppError('INVALID_INPUT', 'The model list query is not well formed');
  }
  return query;
}

/**
 * `listModels` of `HelperHubClient`: `GET /api/models?filter=<tag>&author=<name>&search=<text>&sort=downloads&limit=100` with the
 * `expand[]` fields, following `Link rel="next"` for as many pages as hold `limit` repos (at most 5). A broken item is skipped.
 * @throws {AppError} `INVALID_INPUT` (see {@link checkedQuery}).
 */
export function makeModelLister(http: HfHttp, baseUrl: string): HelperHubClient['listModels'] {
  const list = makePagedLister<ModelQuery, HubRepoRaw>(http, baseUrl, {
    maxPages: ({ limit }) => Math.min(MAX_PAGES, Math.ceil((limit ?? PAGE_SIZE) / PAGE_SIZE)),
    parse: repoFromListItem,
    urlFor: ({ filter, author, search }, withSha) => {
      const params = new URLSearchParams();
      if (filter !== undefined) {
        params.set('filter', filter);
      }
      if (author !== undefined) {
        params.set('author', author);
      }
      if (search !== undefined) {
        params.set('search', search.trim());
      }
      return modelsListUrl(baseUrl, params, withSha);
    },
  });
  return async (query, signal) => {
    const { repos } = await list(checkedQuery(query), signal);
    return { repos: query.limit === undefined ? repos : repos.slice(0, query.limit) };
  };
}
