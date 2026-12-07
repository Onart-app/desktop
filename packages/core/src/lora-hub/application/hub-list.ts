import {
  AppError,
  civitaiBasesOf,
  HubFacetsInputSchema,
  HubListInputSchema,
} from '@onart/contracts';

import {
  countFacets,
  hiddenCount,
  keysStamp,
  makeBuildMemo,
  pageOf,
  rowsToFill,
} from '../../hub/index.ts';
import { loraFields, loraText } from '../domain/facets.ts';
import { arrangeLoras } from '../domain/hub-order.ts';
import { makeVerdictMemo } from './file-view.ts';
import { buildList, patchList } from './hub-build.ts';
import { makeHubListSource } from './list-source.ts';

import type { BuildKit, BuildSource, BuiltList } from './hub-build.ts';
import type { BaseList, HubListSource } from './list-source.ts';
import type { HubClient, LoraHubCache } from './ports.ts';
import type {
  BuildMemo,
  FacetField,
  HubDownloads,
  HubRepoRaw,
  KeyRefused,
  KeySet,
  ThumbIndex,
} from '../../hub/index.ts';
import type { LoraArrangement } from '../domain/hub-order.ts';
import type { LoraCatalog } from '../../loras/index.ts';
import type { Clock } from '../../system/index.ts';
import type {
  Facet,
  HubFacetsInput,
  HubList,
  HubListInput,
  HubRepo,
  Manifest,
  ModelId,
} from '@onart/contracts';

/** Answers `loras.hubList`: one page of the arranged list. */
export type HubListUseCase = (input: HubListInput) => Promise<HubList>;

/** Answers `loras.hubFacets`: the counts of every filter field over the same rows. */
export type HubFacetsUseCase = (input: HubFacetsInput) => Promise<Facet[]>;

/** What `makeHubList` needs. */
export interface HubListDeps {
  client: HubClient;
  cache: LoraHubCache;
  /** The installed files: `list()` is all it uses. */
  catalog: Pick<LoraCatalog, 'list'>;
  /** The adapter registry's manifest finder. */
  manifests: (id: ModelId) => Manifest | undefined;
  clock: Clock;
  thumbs: ThumbIndex;
  /** Files in the download queue; without it nothing is `queued`. */
  downloads?: HubDownloads;
  /** Whether a source's key or token is stored: a gated Hugging Face repo is listed with its download locked until it is (`needsKey`), and with it it is an ordinary row. */
  keySet?: KeySet;
  /** The Civitai models that refused a download made without a key, now: each is listed with its download locked until a Civitai key is stored. Without it no Civitai row is locked. */
  refused?: KeyRefused;
  /** Hands the repos of the rows shown (those whose detail or headers are missing) to the background filler (its `enqueue`); the call replaces what the model's earlier view left waiting. */
  fill?: (model: ModelId, repos: readonly HubRepoRaw[]) => void;
  /** How long a fetched list is fresh; one hour by default. */
  ttlMs?: number;
  /** The pause after a failed refresh with no time of its own; a minute by default. */
  retryMs?: number;
  /** How many files of a repo the filler reads headers of; 12. Repos with more unchecked files than that are not re-queued. */
  headerCap?: number;
}

/**
 * The manifest's hub bases for a model (none when it names no base: its list is then a search for its family's name) and the Civitai
 * base names of its family (none for a family Civitai has no name for), or the refusal for a model that takes no LoRAs.
 */
export function hubBasesOf(
  manifests: HubListDeps['manifests'],
  model: ModelId,
): { manifest: Manifest; bases: string[]; civitaiBases: string[] } {
  const manifest = manifests(model);
  if (manifest === undefined) {
    throw new AppError('NOT_FOUND', `No model ${model}`, { details: { model } });
  }
  if (manifest.loras === undefined) {
    throw new AppError('UNSUPPORTED_BY_MODEL', `${manifest.label} takes no LoRAs`, {
      details: { model },
    });
  }
  return {
    manifest,
    bases: [...(manifest.loras.hub?.baseModels ?? [])],
    civitaiBases: civitaiBasesOf(manifest.loras.hub),
  };
}

/** The text a model's LoRAs are searched for when it names no base: its family's name, else its label. */
const familyOf = (manifest: Manifest): string => manifest.loras?.family ?? manifest.label;

/** The lists a model's rows come from: its bases' (or one wide search), and Civitai's for the family's names, narrowed by what was typed (never by the family name a model with no base is searched for). */
async function loadLists(
  source: HubListSource,
  from: {
    bases: readonly string[];
    civitaiBases: readonly string[];
    search: string | undefined;
    typed: string | undefined;
  },
): Promise<{ lists: BaseList[]; civitaiList: BaseList | undefined }> {
  const { bases, civitaiBases, search, typed } = from;
  return {
    lists:
      search === undefined
        ? await Promise.all(bases.map((base) => source.load(base)))
        : [await source.search(search)],
    civitaiList: civitaiBases.length === 0 ? undefined : await source.civitai(civitaiBases, typed),
  };
}

/** What a built list stays valid under: the keys stored, how fresh each list is, and the installed files. */
const stampOf = (
  deps: Pick<HubListDeps, 'keySet' | 'refused'>,
  from: { lists: readonly BaseList[]; civitaiList: BaseList | undefined; catalog: unknown },
): string =>
  JSON.stringify([
    keysStamp(deps.keySet, deps.refused),
    [...from.lists, ...(from.civitaiList === undefined ? [] : [from.civitaiList])].map((one) => [
      one.fetchedAt,
      one.failure?.reason,
      one.failure?.retryAt,
    ]),
    from.catalog,
  ]);

/**
 * Builds `loras.hubList` and `loras.hubFacets` (with `installed` and the rows of files the hub does not know); `source` is the list source they read, which the detail use cases share. The list's answer is
 * ONE page: every row is built (once, for both), then arranged (`arrangeLoras`: the filters, the narrowing text, the sort) and cut by `cursor` /
 * `limit` (`pageOf`). The cursor is an offset, so while the fill changes a row's words a page may repeat a row of the page before or
 * skip one until the pages are read again; a client dedupes by repo id. Input is parsed here, so a caller may leave out what has a default.
 */
export function makeHubList(deps: HubListDeps): {
  list: HubListUseCase;
  facets: HubFacetsUseCase;
  source: HubListSource;
  /** Tells the list that what rows say changed: all of them, or only those of `repos` (the filler read them). */
  changed: (repos?: readonly string[]) => void;
} {
  const source = makeHubListSource(deps);
  const headerCap = deps.headerCap ?? 12;
  const verdicts = makeVerdictMemo(deps.cache, deps.clock);
  const built: BuildMemo<BuiltList> = makeBuildMemo();

  /**
   * The built rows of `model`'s list: kept while the lists and the installed files stay the same, shared by the list and the facets. The
   * lists are the model's bases', or one wide search: the typed `search`, else, for a model that names no base, its family's name.
   */
  async function builtOf(model: ModelId, typed?: string): Promise<BuiltList> {
    const { manifest, bases, civitaiBases } = hubBasesOf(deps.manifests, model);
    const search = typed ?? (bases.length === 0 ? familyOf(manifest) : undefined);
    const { lists, civitaiList } = await loadLists(source, { bases, civitaiBases, search, typed });
    const catalog = await deps.catalog.list(manifest);
    const stamp = stampOf(deps, { lists, civitaiList, catalog });
    const key = `${model}|${search ?? ''}`;
    const kit = (): BuildKit => ({ headerCap, verdicts, refused: deps.refused?.() ?? [] });
    const from: BuildSource = {
      scope: `lora|${key}`,
      manifest,
      lists,
      bases: search === undefined ? bases : [''],
      civitai: { list: civitaiList, bases: civitaiList === undefined ? [] : civitaiBases },
      search,
      typed: typed !== undefined,
      catalog,
    };
    return built.get(
      key,
      stamp,
      () => buildList(deps, kit(), from),
      // a repo the filler read is shown again alone: its record and headers are the only files read
      (kept, repos) => patchList(deps, kit(), kept, repos),
    );
  }

  /** The built list of `model`, its rows (only the installed ones with `installed`) and the filter fields over them. */
  async function viewOf(model: ModelId, installed: boolean, search?: string) {
    const one = await builtOf(model, search);
    return {
      one,
      rows: installed ? one.items.filter((repo) => repo.installed) : one.items,
      fields: loraFields((repo) => one.meta.get(repo)),
    };
  }

  const list: HubListUseCase = async (input) => {
    const { model, search, sort, filters, installed, narrow, cursor, limit } =
      HubListInputSchema.parse(input);
    const { one, rows, fields } = await viewOf(model, installed, search);
    const { arranged, ...page } = pageOfLoras(
      rows,
      {
        sort,
        filters,
        narrow,
        cursor,
        limit,
        ...(one.search === undefined ? {} : { exact: one.search }),
      },
      fields,
    );
    // the reader gets the rows of the pages loaded so far; what it still waits for from a view he left is dropped
    deps.fill?.(model, rowsToFill(arranged, page.next, one.fill));
    return { fetch: one.fetch, sources: one.sources, ...page };
  };

  const facets: HubFacetsUseCase = async (input) => {
    const { model, search, filters, installed, narrow, field, all } =
      HubFacetsInputSchema.parse(input);
    const { one, rows, fields } = await viewOf(model, installed, search);
    const counted = countFacets(rows, { filters, narrow, text: loraText }, fields, {
      field,
      all,
    });
    // a model with one hub base has nothing to choose between
    return one.bases < 2 ? counted.filter((facet) => facet.field !== 'base') : counted;
  };

  return { list, facets, source, changed: built.bump };
}

/** The page of the LoRA rows the filters and the narrowing text leave, arranged by `sort`, with how many the filters hide. */
function pageOfLoras(
  rows: readonly HubRepo[],
  query: LoraArrangement & { cursor: number | undefined; limit: number },
  fields: readonly FacetField<HubRepo>[],
) {
  const arranged = arrangeLoras(rows, query, fields);
  const hidden = hiddenCount(rows, loraText, query.narrow, arranged.length);
  return { ...pageOf(arranged, query.cursor, query.limit, hidden), arranged };
}
