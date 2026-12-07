import { AppError } from '@onart/contracts';

import { hubFailure } from './hf-errors.ts';
import { repoFromListItem } from './hf-schemas.ts';
import { checkedId, jsonOf } from './hf-urls.ts';

import type { Call, HfHttp } from './hf-http.ts';
import type { HubRepoRaw } from '@onart/core';

/** Pages of the LoRA list answer that are followed, at most. */
const MAX_PAGES = 10;

/** The fields asked of the LoRA list call (`expand[]`); `sha` is dropped if Hugging Face refuses it. */
const LIST_FIELDS = [
  'author',
  'likes',
  'downloads',
  'lastModified',
  'createdAt',
  'tags',
  'gated',
  'cardData',
  'siblings',
  'pipeline_tag',
  'sha',
] as const;

interface Page {
  items: unknown[];
  next?: string;
}

/** Whether an error is Hugging Face refusing the request (a 400), as for an `expand` field it does not know. */
const isRefusal = (error: unknown): boolean =>
  error instanceof AppError && error.details?.status === 400;

/** The `rel="next"` target of a `Link` header. */
function nextLink(header: string | null): string | undefined {
  return header === null ? undefined : /<([^>]+)>\s*;\s*rel="?next"?/.exec(header)?.[1];
}

/** What {@link makePagedLister} needs to know about one kind of list. */
export interface PagedListing<Query, Repo extends { readonly id: string }> {
  /** The first page's URL; `withSha` is false once Hugging Face refused the `sha` field. */
  urlFor(query: Query, withSha: boolean): string;
  /** One item as a repo, or `undefined` for a broken one (skipped). */
  parse(item: unknown): Repo | undefined;
  /** Pages followed, the first included: a number for every query, or a function of the query (a wide list follows more). */
  maxPages: number | ((query: Query) => number);
}

/**
 * A list call that follows `Link rel="next"` for at most `maxPages` pages, skips broken items (the first copy of an
 * id wins) and, when Hugging Face answers 400 to the first page (an `expand[]` field it does not know), asks again
 * without `sha` and remembers.
 */
export function makePagedLister<Query, Repo extends { readonly id: string }>(
  http: HfHttp,
  baseUrl: string,
  listing: PagedListing<Query, Repo>,
): (query: Query, signal?: AbortSignal) => Promise<{ repos: Repo[] }> {
  let shaListed = true;

  const page = async (call: Call, url: string): Promise<Page> => {
    const response = await call.get(url);
    const body = await jsonOf(response);
    if (!Array.isArray(body)) {
      throw hubFailure('format', 'The Hugging Face list is not an array');
    }
    const next = nextLink(response.headers.get('link'));
    return {
      items: body as unknown[],
      ...(next === undefined ? {} : { next: new URL(next, baseUrl).toString() }),
    };
  };

  const firstPage = async (call: Call, query: Query): Promise<Page> => {
    try {
      return await page(call, listing.urlFor(query, shaListed));
    } catch (error) {
      // an unknown `expand` field is a 400: ask again without `sha` (details then age out by time)
      if (shaListed && isRefusal(error)) {
        shaListed = false;
        return page(call, listing.urlFor(query, false));
      }
      throw error;
    }
  };

  const collect = (repos: Map<string, Repo>, items: readonly unknown[]): void => {
    for (const item of items) {
      const repo = listing.parse(item);
      if (repo !== undefined && !repos.has(repo.id)) {
        repos.set(repo.id, repo);
      }
    }
  };

  // Each page is a run of its own, so the timeout means one answer took too long, not that a long list did.
  return async (query, signal) => {
    const repos = new Map<string, Repo>();
    let current = await http.run((call) => firstPage(call, query), { signal });
    collect(repos, current.items);
    const maxPages =
      typeof listing.maxPages === 'function' ? listing.maxPages(query) : listing.maxPages;
    for (let pages = 1; current.next !== undefined && pages < maxPages; pages += 1) {
      const url = current.next;
      current = await http.run((call) => page(call, url), { signal });
      collect(repos, current.items);
    }
    return { repos: [...repos.values()] };
  };
}

/**
 * The URL of a model list call: `query` (what narrows it) with the downloads order, a page of 100 and the `expand[]` fields of a
 * repo card (`sha` only when `withSha`, as Hugging Face may refuse it).
 */
export function modelsListUrl(baseUrl: string, query: URLSearchParams, withSha: boolean): string {
  query.set('sort', 'downloads');
  query.set('limit', '100');
  for (const field of LIST_FIELDS) {
    if (field !== 'sha' || withSha) {
      query.append('expand[]', field);
    }
  }
  return `${baseUrl}/api/models?${query.toString()}`;
}

/** The LoRA list call's URL: the `lora` filter, what narrows it (a base model or a search text), the downloads order and the `expand[]` fields. */
function loraListUrl(
  baseUrl: string,
  narrowed: { base: string } | { search: string },
  withSha: boolean,
): string {
  const query = new URLSearchParams();
  if ('base' in narrowed) {
    query.append('filter', `base_model:adapter:${narrowed.base}`);
  }
  query.append('filter', 'lora');
  if ('search' in narrowed) {
    query.set('search', narrowed.search);
  }
  return modelsListUrl(baseUrl, query, withSha);
}

/** The longest search text sent, and the pages a search follows (a search is a window, not the whole list). */
const MAX_SEARCH = 100;
const SEARCH_PAGES = 3;

/**
 * The list call of `HubClient`: `GET /api/models?filter=base_model:adapter:<id>&filter=lora&sort=downloads&limit=100`
 * with the `expand[]` fields, following `Link rel="next"` (at most 10 pages). A broken item is skipped.
 */
export function makeAdapterLister(
  http: HfHttp,
  baseUrl: string,
): (baseModel: string, signal?: AbortSignal) => Promise<{ repos: HubRepoRaw[] }> {
  const list = makePagedLister<string, HubRepoRaw>(http, baseUrl, {
    maxPages: MAX_PAGES,
    parse: repoFromListItem,
    urlFor: (base, withSha) => loraListUrl(baseUrl, { base }, withSha),
  });
  return async (baseModel, signal) => list(checkedId(baseModel), signal);
}

/**
 * The wide search call of `HubClient`: `GET /api/models?filter=lora&search=<text>&sort=downloads&limit=100`, whatever base model a
 * LoRA names (at most 3 pages). A broken item is skipped.
 * @throws {AppError} `INVALID_INPUT` for a text that is empty or over 100 characters.
 */
export function makeLoraSearcher(
  http: HfHttp,
  baseUrl: string,
): (text: string, signal?: AbortSignal) => Promise<{ repos: HubRepoRaw[] }> {
  const list = makePagedLister<string, HubRepoRaw>(http, baseUrl, {
    maxPages: SEARCH_PAGES,
    parse: repoFromListItem,
    urlFor: (search, withSha) => loraListUrl(baseUrl, { search }, withSha),
  });
  return async (text, signal) => {
    const trimmed = text.trim();
    if (trimmed === '' || trimmed.length > MAX_SEARCH) {
      throw new AppError('INVALID_INPUT', 'The search text is empty or too long');
    }
    return list(trimmed, signal);
  };
}
