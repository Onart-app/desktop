import { AppError } from '@onart/contracts';

import { makePagedLister } from './hf-list.ts';
import { llmRepoFromListItem } from './hf-schemas.ts';

import type { HfHttp } from './hf-http.ts';
import type { LlmHubClient, LlmRepoRaw } from '@onart/core';

/** Pages of one GGUF list that are followed, at most, when the query names no window. */
const MAX_PAGES = 5;

/** Repos one list page holds (`limit=`). */
const PAGE_SIZE = 100;

/** The pipeline tags a chat-capable GGUF repo carries; each is one list call, the answers are merged. */
const PIPELINE_TAGS = ['text-generation', 'image-text-to-text', 'any-to-any'] as const;

/** The fields asked of the GGUF list (`expand[]`); `sha` is dropped if Hugging Face refuses it. */
const LIST_FIELDS = [
  'gguf',
  'downloads',
  'likes',
  'lastModified',
  'createdAt',
  'gated',
  'tags',
  'pipeline_tag',
  'sha',
  'cardData',
] as const;

/** The longest search text sent. */
const MAX_SEARCH = 100;

interface GgufQuery {
  author?: string | undefined;
  search?: string | undefined;
  limit?: number | undefined;
  tag: (typeof PIPELINE_TAGS)[number];
}

const OWNER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;

/** The pages that hold `limit` repos, or the default cap when the query names no window. */
const pagesFor = (limit: number | undefined): number =>
  limit === undefined ? MAX_PAGES : Math.ceil(limit / PAGE_SIZE);

/** Refuses a window that is no positive whole number, and a list of everything (neither author nor search) with no window. */
function checkWindow(query: { author?: string; search?: string; limit?: number }): void {
  const { author, search, limit } = query;
  if (author === undefined && search === undefined && limit === undefined) {
    throw new AppError('INVALID_INPUT', 'A GGUF list of everything needs a window (limit)');
  }
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) {
    throw new AppError('INVALID_INPUT', 'The window of a GGUF list is a positive whole number');
  }
}

/** Refuses an author that is no owner name and a search that is empty or too long. */
function checkTexts(author: string | undefined, search: string | undefined): void {
  if (author !== undefined && !OWNER.test(author)) {
    throw new AppError('INVALID_INPUT', `${author} is not a Hugging Face author`);
  }
  if (search !== undefined && (search === '' || search.length > MAX_SEARCH)) {
    throw new AppError('INVALID_INPUT', 'The search text is empty or too long');
  }
}

/**
 * The query with its search text trimmed.
 * @throws {AppError} `INVALID_INPUT` for both `author` and `search`, for neither without a `limit` (the wide list is
 * a window of the most downloaded), a `limit` that is not a positive whole number, an author that is no owner name, or
 * a search that is empty or over 100 characters.
 */
function checkedQuery(query: { author?: string; search?: string; limit?: number }): {
  author?: string;
  search?: string;
  limit?: number;
} {
  const search = query.search?.trim();
  if (query.author !== undefined && search !== undefined) {
    throw new AppError('INVALID_INPUT', 'A GGUF list asks for an author or a search, not both');
  }
  checkWindow({ ...query, ...(search === undefined ? {} : { search }) });
  checkTexts(query.author, search);
  return {
    ...(query.author === undefined ? {} : { author: query.author }),
    ...(search === undefined ? {} : { search }),
    ...(query.limit === undefined ? {} : { limit: query.limit }),
  };
}

/**
 * `listGguf` of `LlmHubClient`: `GET /api/models?filter=gguf&pipeline_tag=<tag>&sort=downloads&limit=100`
 * with the `expand[]` fields and `author=` or `search=`, once per pipeline tag, each following `Link rel="next"`
 * (at most 5 pages, or as many as hold `limit` repos). With neither `author` nor `search` it is the wide list of the `limit`
 * most downloaded repos on Hugging Face. The answers are merged by repo id, the first one wins, so the order is downloads
 * within a tag; with a `limit` the merge is sorted by downloads and cut to it. A broken item is skipped; a tag whose
 * call fails fails the list. The query is checked first (`INVALID_INPUT`: not both of `author` and `search`, an owner
 * name, a search of 1-100 characters, a wide list with a window).
 */
export function makeGgufLister(http: HfHttp, baseUrl: string): LlmHubClient['listGguf'] {
  const list = makePagedLister<GgufQuery, LlmRepoRaw>(http, baseUrl, {
    maxPages: (query) => pagesFor(query.limit),
    parse: llmRepoFromListItem,
    urlFor: (query, withSha) => {
      const params = new URLSearchParams();
      params.set('filter', 'gguf');
      params.set('pipeline_tag', query.tag);
      if (query.author !== undefined) {
        params.set('author', query.author);
      }
      if (query.search !== undefined) {
        params.set('search', query.search);
      }
      params.set('sort', 'downloads');
      params.set('limit', '100');
      for (const field of LIST_FIELDS) {
        if (field !== 'sha' || withSha) {
          params.append('expand[]', field);
        }
      }
      return `${baseUrl}/api/models?${params.toString()}`;
    },
  });

  return async (query, signal) => {
    const { author, search, limit } = checkedQuery(query);
    const merged = new Map<string, LlmRepoRaw>();
    for (const tag of PIPELINE_TAGS) {
      const { repos } = await list({ author, search, limit, tag }, signal);
      for (const repo of repos) {
        if (!merged.has(repo.id)) {
          merged.set(repo.id, repo);
        }
      }
    }
    const repos = [...merged.values()];
    return {
      repos:
        limit === undefined
          ? repos
          : repos.sort((a, b) => b.downloads - a.downloads).slice(0, limit),
    };
  };
}
