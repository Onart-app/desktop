import { detailIsCurrent, fetchStateOf, makeBuildMemo, mapLimit } from '../../hub/index.ts';
import { modelFiles } from '../domain/hub-repo.ts';
import { CATALOG_KEY } from './hub-source.ts';
import { judgeRepo, PAGE_FILES } from './hub-view.ts';

import type { DiffusionHubCache } from './hub-ports.ts';
import type { HubList, DiffusionListSource } from './hub-source.ts';
import type { JudgeDeps } from './hub-view.ts';
import type { MemoryBudget } from '../domain/catalog-row.ts';
import type { HubRepoRaw } from '../../hub/index.ts';
import type { Clock, Timers } from '../../system/index.ts';
import type { DiffusionEntry, HubFetchState, LocalRead } from '@onart/contracts';

/** How long a call looks for the list before it leaves it to arrive, and how long a look is kept. */
const LOOK_MS = 400;
const LOOK_REUSE_MS = 10_000;
/** The most repos remembered for the background reader. */
const KNOWN_MAX = 3_000;
/** How many repos' cache files are read at once while a list is built. */
const READ_CONCURRENCY = 16;

/** What the rows are built from. */
export interface HubRowsDeps extends JudgeDeps {
  cache: Pick<DiffusionHubCache, 'repo' | 'header' | 'list'>;
  clock: Clock;
  /** For the short look at the list before it is left to arrive. */
  timers: Timers;
  source: Pick<DiffusionListSource, 'catalog' | 'search'>;
  /** Told when the rows built so far are out of date (the list arrived); the owner of the memo builds them again. */
  changed: () => void;
}

/** One repo of a list as a row. */
interface Shown {
  readonly row: DiffusionEntry;
  readonly raw: HubRepoRaw;
}

/** The studio's list of Hugging Face repos as rows, with how fresh it is. */
export interface HubRows {
  readonly rows: readonly DiffusionEntry[];
  readonly fetch: HubFetchState;
}

/** The rows and what the reader needs of them. */
export interface HubRowsBuilder {
  /** The rows of the studio's list, or, with `search`, of a wide search; a list that is not here yet is not waited for. */
  rows(input: { search?: string | undefined; budget: MemoryBudget }): Promise<HubRows>;
  /** A repo of the lists built so far, as the list named it; `undefined` for one no list has named. */
  listed(id: string): HubRepoRaw | undefined;
  /** Marks every row built so far as out of date, or, with `repos`, only the rows of those repos (the list itself stays as it was). */
  bump(repos?: readonly string[]): void;
}

/** The headers the cache holds of a repo's first model files, by the file's sha256. */
async function cachedReads(
  cache: Pick<DiffusionHubCache, 'header'>,
  detail: HubRepoRaw,
  minBytes: number | undefined,
): Promise<ReadonlyMap<string, LocalRead>> {
  const reads = await Promise.all(
    modelFiles(detail, minBytes)
      .slice(0, PAGE_FILES)
      .map(async (file) => [file.sha256, (await cache.header(file.sha256))?.data] as const),
  );
  return new Map(
    reads.flatMap(([sha, read]) => (read === undefined ? [] : [[sha, read] as const])),
  );
}

/** One listed repo as a row: judged from what the cache holds, the files and headers it lacks left to the reader. */
async function showRepo(
  deps: HubRowsDeps,
  listed: HubRepoRaw,
  place: number,
  context: { budget: MemoryBudget; now: number },
): Promise<Shown> {
  const cached = await deps.cache.repo(listed.id);
  const detail =
    cached !== undefined &&
    detailIsCurrent({ detail: cached.data.repo, fetchedAt: cached.at, listed, now: context.now })
      ? cached.data.repo
      : undefined;
  const repo = { ...(detail ?? listed), gated: listed.gated || detail?.gated === true };
  const reads =
    detail === undefined
      ? new Map<string, LocalRead>()
      : await cachedReads(deps.cache, detail, deps.family().minModelBytes);
  const { row } = judgeRepo(deps, {
    repo,
    detailed: detail !== undefined,
    reads,
    place,
    budget: context.budget,
  });
  return { raw: listed, row };
}

/** What a built list stays valid under: the list's freshness, the memory, the families and whether a token is stored. */
function stampOf(deps: HubRowsDeps, list: HubList, budget: MemoryBudget): string {
  const family = deps.family();
  return [
    list.fetchedAt,
    list.failure?.reason,
    list.failure?.retryAt,
    budget.gpuTotalMb,
    budget.ramTotalMb,
    family.entries.length,
    family.waiting?.length ?? 0,
    family.gguf ?? false,
    deps.keySet?.('huggingface') ?? false,
  ].join('|');
}

/** `kept` with the rows of the `changed` repos shown again, each from its own record and headers; every other row is the one kept. */
function patchRows(
  deps: HubRowsDeps,
  kept: readonly Shown[],
  changed: ReadonlySet<string>,
  budget: MemoryBudget,
): Promise<readonly Shown[]> {
  const now = deps.clock.now().getTime();
  return mapLimit(kept, READ_CONCURRENCY, (one, place) =>
    changed.has(one.raw.id)
      ? showRepo(deps, one.raw, place, { budget, now })
      : Promise.resolve(one),
  );
}

/** Builds the rows of the lists, kept while the list, the memory and the families stay the same. */
export function makeHubRows(deps: HubRowsDeps): HubRowsBuilder {
  const { cache, clock } = deps;
  const built = makeBuildMemo<readonly Shown[]>();
  const known = new Map<string, HubRepoRaw>();
  let looked: { at: number; list: HubList } | undefined;
  let arriving = false;

  /** Every repo of `list` as a row. */
  async function buildList(list: HubList, budget: MemoryBudget): Promise<readonly Shown[]> {
    const now = clock.now().getTime();
    const shown = await mapLimit(list.repos, READ_CONCURRENCY, (repo, place) =>
      showRepo(deps, repo, place, { budget, now }),
    );
    for (const one of shown) {
      known.set(one.raw.id, one.raw);
    }
    // the oldest repos go once the lists built since the start hold more than the reader will ever be asked for
    for (const oldest of [...known.keys()].slice(0, Math.max(0, known.size - KNOWN_MAX))) {
      known.delete(oldest);
    }
    return shown;
  }

  function builtOf(key: string, list: HubList, budget: MemoryBudget): Promise<readonly Shown[]> {
    return built.get(
      key,
      stampOf(deps, list, budget),
      () => buildList(list, budget),
      // a repo the reader changed is shown again alone: its record and headers are the only files read
      (kept, repos) => patchRows(deps, kept, repos, budget),
    );
  }

  /**
   * The studio's list as the cache holds it now: a list that is not fresh is refreshed meanwhile, never waited for beyond a short look, and
   * announced when it arrives. A look is kept for a few seconds, so the page, the counts and the next page do not read the cache again.
   */
  async function look(): Promise<HubList> {
    const now = clock.now().getTime();
    if (looked !== undefined && now - looked.at < LOOK_REUSE_MS) {
      return looked.list;
    }
    // the source never rejects on a failed refresh (its failure is the list's state); anything else leaves the look to the cache
    const run = deps.source.catalog().catch(() => undefined);
    let cancel = (): void => undefined;
    const timeout = new Promise<undefined>((resolve) => {
      cancel = deps.timers.after(LOOK_MS, () => {
        resolve(undefined);
      });
    });
    const quick = await Promise.race([run, timeout]);
    cancel();
    if (quick !== undefined) {
      looked = { at: now, list: quick };
      return quick;
    }
    if (!arriving) {
      arriving = true;
      void run.then(() => {
        arriving = false;
        deps.changed();
      });
    }
    const kept = await cache.list(CATALOG_KEY);
    return { repos: kept?.data ?? [], ...(kept === undefined ? {} : { fetchedAt: kept.at }) };
  }

  return {
    rows: async ({ search, budget }) => {
      const list = search === undefined ? await look() : await deps.source.search(search);
      const key = search === undefined ? 'catalog' : `search:${search.toLowerCase()}`;
      const rows = (await builtOf(key, list, budget)).map((one) => one.row);
      return {
        // the list shows what runs or can be chosen; what cannot run is for a search, with its reason
        rows: search === undefined ? rows.filter((row) => row.hub?.state !== 'refused') : rows,
        fetch: fetchStateOf(list.fetchedAt, list.failure),
      };
    },
    listed: (id) => known.get(id),
    bump: (repos) => {
      if (repos === undefined) {
        looked = undefined;
      }
      built.bump(repos);
    },
  };
}
