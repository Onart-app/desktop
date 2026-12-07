import { LlmHubFacetsInputSchema, LlmHubListInputSchema } from '@onart/contracts';

import {
  countFacets,
  detailIsCurrent,
  fetchStateOf,
  hiddenCount,
  makeBuildMemo,
  mapLimit,
  pageOf,
  rowsToFill,
} from '../../hub/index.ts';
import { familyOf, makerOf } from '../domain/classify.ts';
import { llmFields, llmText } from '../domain/facets.ts';
import { localRow, ownModels } from '../domain/local-rows.ts';
import { arrangeRepos } from './hub-order.ts';
import { makeLlmListSource } from './list-source.ts';
import { readEnv, readingOf, viewRepo } from './repo-view.ts';

import type { BuildMemo, HubDownloads, KeySet } from '../../hub/index.ts';
import type { LlmList, LlmListSource } from './list-source.ts';
import type { RepoEnv, RepoView } from './repo-view.ts';
import type { LlmRowMeta } from '../domain/facets.ts';
import type {
  LlmHubCache,
  LlmHubClient,
  LlmInstalledModels,
  LlmInstalledSource,
  LlmRepoRaw,
} from './ports.ts';
import type { Clock, GpuProbe, MemoryProbe } from '../../system/index.ts';
import type {
  Facet,
  LlmHubFacetsInput,
  LlmHubList,
  LlmHubListInput,
  LlmHubRepo,
} from '@onart/contracts';

/** Answers `llm.hubList`: one page of the arranged list. */
export type LlmHubListUseCase = (input: LlmHubListInput) => Promise<LlmHubList>;

/** Answers `llm.hubFacets`: the counts of every filter field over the same rows as the list. */
export type LlmHubFacetsUseCase = (input: LlmHubFacetsInput) => Promise<Facet[]>;

/** What `makeLlmHubList` needs. */
export interface LlmHubListDeps {
  client: LlmHubClient;
  cache: LlmHubCache;
  clock: Clock;
  /** The GPU's memory the fit words are judged against. */
  gpu: GpuProbe;
  /** The PC's RAM, the spill room of a model that does not fit the GPU. */
  memory: MemoryProbe;
  /** The models on this PC. */
  installed: LlmInstalledSource;
  /** The models on this PC in full: the ones no repo claims are listed after the repos as the user's own files (`local` rows); without it the list holds repos only. */
  models?: LlmInstalledModels;
  /** Files in the download queue; without it nothing is `queued`. */
  downloads?: HubDownloads;
  /** Whether a source's token is stored: a gated repo is listed with its download locked until it is (`needsKey`), and with it an ordinary row. */
  keySet?: KeySet;
  /** The running llama-server's build, to tell a new architecture from one it cannot run; absent: judged by the literal alone. */
  engineBuild?: () => Promise<number | undefined>;
  /** Hands the repos of the rows shown (those whose detail or header is missing) to the background filler (its `enqueue`); the call replaces what the earlier view left waiting. */
  fill?: (repos: readonly LlmRepoRaw[]) => void;
  /** How long the catalog is fresh; one hour by default. */
  catalogTtlMs?: number;
  /** How long a wide search is fresh; ten minutes by default. */
  searchTtlMs?: number;
  /** The pause after a failed refresh with no time of its own; a minute by default. */
  retryMs?: number;
}

/** The list use case with the list source it reads, which the detail and the download plan share. */
export interface LlmHubListing {
  readonly list: LlmHubListUseCase;
  readonly facets: LlmHubFacetsUseCase;
  readonly source: LlmListSource;
  /**
   * Tells the list that what a row says changed (a download moved or landed, a model was installed): the rows built so far are
   * built again by the next call; with `repos` (the background fill read them) only the rows of those repos are. Without it a
   * built list is kept only while the list's fetch time, the GPU, the RAM and the installed files stay the same.
   */
  readonly changed: (repos?: readonly string[]) => void;
}

/** One repo as `showRepo` shows it. */
type ShownRepo = { item: LlmHubRepo; meta: LlmRowMeta; needsFill: boolean } | undefined;

/** The rows of one list built once for its pages, with the freshness of the data and what the filler still has to read. */
interface BuiltList {
  readonly items: readonly LlmHubRepo[];
  /** By repo id: what the filters need besides a row. */
  readonly meta: ReadonlyMap<string, LlmRowMeta>;
  readonly fetch: LlmHubList['fetch'];
  readonly gpu: LlmHubList['gpu'];
  readonly ramMb: LlmHubList['ramMb'];
  /** By repo id: the repos the filler still has to read; the list call hands it those of the rows it shows. */
  readonly fill: ReadonlyMap<string, LlmRepoRaw>;
  /** What the rows were built from, kept so one repo's row can be built again alone. */
  readonly parts: {
    readonly loaded: LlmList;
    readonly env: RepoEnv;
    readonly shown: readonly ShownRepo[];
  };
}

/** The cached detail of a repo while it still describes the repo's commit; `undefined` when there is none or it is stale. */
async function currentDetail(
  deps: Pick<LlmHubListDeps, 'cache'>,
  listed: LlmRepoRaw,
  now: number,
): Promise<LlmRepoRaw | undefined> {
  const cached = await deps.cache.repo(listed.id);
  if (cached === undefined) {
    return undefined;
  }
  return detailIsCurrent({ detail: cached.data.repo, fetchedAt: cached.at, listed, now })
    ? cached.data.repo
    : undefined;
}

/**
 * One repo as the list shows it, and whether the filler still has to read it. Without a current detail it is a bare row;
 * with one every file is judged, and the header of the quant the filler reads decides whether the estimate is exact.
 * `undefined` when the detail shows the repo has no runnable model file at all.
 */
async function showRepo(
  deps: LlmHubListDeps,
  listed: LlmRepoRaw,
  env: RepoEnv,
  now: number,
): Promise<ShownRepo> {
  const detail = await currentDetail(deps, listed, now);
  if (detail === undefined) {
    const view = viewRepo({ listed, env });
    return { item: view.row, meta: metaOf(listed, view), needsFill: true };
  }
  const bare = viewRepo({ listed, detail, env });
  if (bare.files?.models.length === 0) {
    return undefined;
  }
  const header =
    bare.headerFile === undefined
      ? undefined
      : (await deps.cache.header(bare.headerFile.sha256))?.data;
  const full = header === undefined ? bare : viewRepo({ listed, detail, header, env });
  return {
    item: full.row,
    meta: metaOf(listed, full),
    // a gated repo's headers cannot be read before a token is stored: the filler does not try them
    needsFill:
      bare.headerFile !== undefined && header === undefined && full.row.needsKey === undefined,
  };
}

/** The answer from the rows each repo was shown as, in the list's order. */
function assemble(loaded: LlmList, env: RepoEnv, shown: readonly ShownRepo[]): BuiltList {
  const items: LlmHubRepo[] = [];
  const meta = new Map<string, LlmRowMeta>();
  const fill = new Map<string, LlmRepoRaw>();
  shown.forEach((one, index) => {
    const repo = loaded.repos[index];
    if (one !== undefined && repo !== undefined) {
      items.push(one.item);
      meta.set(one.item.repo, one.meta);
      if (one.needsFill) {
        fill.set(repo.id, repo);
      }
    }
  });
  return {
    items,
    meta,
    fetch: fetchStateOf(loaded.fetchedAt, loaded.failure),
    ...readingOf(env),
    fill,
    parts: { loaded, env, shown },
  };
}

/** What the filters need of a repo besides its row: its maker, its family and the quants it offers. */
function metaOf(listed: LlmRepoRaw, view: RepoView): LlmRowMeta {
  const classify = {
    repo: listed.id,
    baseModel: listed.baseModel,
    architecture: view.row.architecture,
  };
  return {
    maker: makerOf(classify),
    family: familyOf(classify),
    quants: [...new Set(view.quants.map((file) => file.label))],
  };
}

/**
 * The rows of `one` and, for the studio's own catalog (a wide search lists what Hugging Face found for the text), the files of his own after them: the models
 * on this PC that came from no repo and that no row of the list claims as its quant. They are read on every call, not kept with the built rows: the
 * user's own parameters and the GPU's reading change what a card says without the hub's list changing.
 */
async function withOwn(
  deps: Pick<LlmHubListDeps, 'models'>,
  one: BuiltList,
  search: string | undefined,
): Promise<Pick<BuiltList, 'items' | 'meta'>> {
  if (search !== undefined || deps.models === undefined) {
    return one;
  }
  const claimed = new Set(
    one.items.flatMap((repo) => (repo.here ?? []).map((id) => id.toLowerCase())),
  );
  const taken = new Set(one.items.map((repo) => repo.repo.toLowerCase()));
  const own = ownModels(await deps.models.list(), claimed).map((model) => localRow(model, taken));
  return {
    items: [...one.items, ...own.map((row) => row.item)],
    meta: new Map([...one.meta, ...own.map((row) => [row.item.repo, row.meta] as const)]),
  };
}

/**
 * Builds `llm.hubList`: the studio's catalog (the shortlist first, then the allow-listed authors by
 * downloads) or, with `search`, a wide search over Hugging Face. Each repo carries the memory fit of its recommended or
 * smallest quant for the green / yellow / red marks. It never fetches a detail: it reads the cache and hands
 * the rest to `fill`, so it stays fast. `source` is the list source the detail and the download plan share.

 * The answer is ONE page: every row is built, then arranged (`arrangeRepos`: filter, narrow, sort) and cut by `cursor` / `limit`
 * (`pageOf`). The cursor is an offset into the arranged list, so while the background fill changes fit words, or a download
 * lands, a row can move between two page calls: a page may then repeat a row of the page before or skip one until the pages are read
 * again. A client dedupes by repo id and reads the loaded pages again on every `llm.hub` event. Input is parsed here, so a caller
 * (a test, the router) may leave out what has a default.
 */
export function makeLlmHubList(deps: LlmHubListDeps): LlmHubListing {
  const source = makeLlmListSource(deps);
  const built: BuildMemo<BuiltList> = makeBuildMemo();

  /** Every row of `loaded`, read from the cache; what is missing is handed to the filler by the list call, for the rows it shows. */
  async function buildList(loaded: LlmList, env: RepoEnv): Promise<BuiltList> {
    const now = deps.clock.now().getTime();
    const shown = await mapLimit(loaded.repos, 16, (repo) => showRepo(deps, repo, env, now));
    return assemble(loaded, env, shown);
  }

  /** `kept` with the rows of the `changed` repos shown again, each from its own record and header; every other row is the one kept. */
  async function patchList(kept: BuiltList, changed: ReadonlySet<string>): Promise<BuiltList> {
    const { loaded, env, shown } = kept.parts;
    const now = deps.clock.now().getTime();
    const next = await mapLimit(loaded.repos, 16, (repo, index) =>
      changed.has(repo.id) ? showRepo(deps, repo, env, now) : Promise.resolve(shown[index]),
    );
    return assemble(loaded, env, next);
  }

  /** The built rows of the catalog or of a wide search: kept while the list, the GPU, the RAM and the installed files stay the same. */
  async function builtOf(search: string | undefined): Promise<BuiltList> {
    const loaded: LlmList =
      search === undefined ? await source.catalog() : await source.search(search);
    const env = await readEnv(deps);
    const stamp = [
      loaded.fetchedAt,
      loaded.failure?.reason,
      loaded.failure?.retryAt,
      env.gpuTotalMb,
      env.ramTotalMb,
      env.installedKey,
      env.engineBuild,
      deps.keySet?.('huggingface') ?? false,
    ].join('|');
    return built.get(
      search?.toLowerCase() ?? '',
      stamp,
      () => buildList(loaded, env),
      // a repo the filler read is shown again alone: its record and header are the only files read
      patchList,
    );
  }

  /** What a list and a facet count read: the built list with his own files, only the installed rows when asked, and their fields. */
  async function rowsOf(search: string | undefined, installed: boolean | undefined) {
    const one = await builtOf(search);
    const shown = await withOwn(deps, one, search);
    const rows = installed === true ? shown.items.filter((repo) => repo.installed) : shown.items;
    return { one, rows, fields: llmFields((repo) => shown.meta.get(repo)) };
  }

  const list: LlmHubListUseCase = async (input) => {
    const { search, sort, filters, installed, narrow, cursor, limit } =
      LlmHubListInputSchema.parse(input);
    const { one, rows, fields } = await rowsOf(search, installed);
    const arranged = arrangeRepos(rows, { sort, filters, narrow }, fields);
    const page = pageOf(
      arranged,
      cursor,
      limit,
      hiddenCount(rows, llmText, narrow, arranged.length),
    );
    // the reader gets the rows of the pages loaded so far; what it still waits for from a view he left is dropped
    deps.fill?.(rowsToFill(arranged, page.next, one.fill));
    return { fetch: one.fetch, gpu: one.gpu, ramMb: one.ramMb, ...page };
  };

  const facets: LlmHubFacetsUseCase = async (input) => {
    const { search, filters, installed, narrow, field, all } = LlmHubFacetsInputSchema.parse(input);
    const { one, rows, fields } = await rowsOf(search, installed);
    const counted = countFacets(rows, { filters, narrow, text: llmText }, fields, { field, all });
    // with no GPU reading every fit is `unknown`, so the memory select filters nothing
    return one.gpu === null ? counted.filter((facet) => facet.field !== 'memory') : counted;
  };

  return { list, facets, source, changed: built.bump };
}
