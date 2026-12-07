import { makeHubFiller } from '../../hub/index.ts';
import { headerTargets } from '../domain/hub-verdict.ts';
import { makeHubInstallPlan } from './hub-install.ts';
import { makeDiffusionLoader } from './hub-loader.ts';
import { makeHubPage } from './hub-page.ts';
import { makeHubRows } from './hub-rows.ts';
import { makeDiffusionListSource } from './hub-source.ts';
import { keyOf } from './hub-view.ts';
import { familyBases } from '../domain/hub-repo.ts';

import type { HubInstallInput, HubInstallPlan } from './hub-install.ts';
import type { HubPage } from './hub-page.ts';
import type { DiffusionHubCache, DiffusionHubClient } from './hub-ports.ts';
import type { HubRows } from './hub-rows.ts';
import type { MemoryBudget } from '../domain/catalog-row.ts';
import type { HubRepoRaw, KeySet, ThumbIndex } from '../../hub/index.ts';
import type { Clock, Timers } from '../../system/index.ts';
import type { FamilyContext } from '../../template-catalog/index.ts';
import type { HubInstall, LocalRead } from '@onart/contracts';

export type { HubInstallInput, HubInstallPlan } from './hub-install.ts';
export type { HubPage } from './hub-page.ts';
export type { HubRows } from './hub-rows.ts';

/** What the Hugging Face door of «Моделі зображень» is built from. */
export interface DiffusionHubDeps {
  client: DiffusionHubClient;
  cache: DiffusionHubCache;
  clock: Clock;
  /** For the pauses of the background reader and the short look at the list before it is left to arrive. */
  timers: Timers;
  /** The families a file is judged against (`judgeLocal`): the index's entries, the generic graph and the engine's waiting families, read at each call. */
  family: () => FamilyContext;
  /** Whether a source's token is stored: a gated repo is listed with its download locked until it is (`needsKey`). */
  keySet?: KeySet | undefined;
  /** Told when what a row says changed (the list arrived, the background reader read a repo): the studio publishes `models.catalog-changed`. */
  changed: () => void;
  /** The record of an installed repo, or `undefined`: a repo has one file at a time (`plan` refuses another). */
  installed?: ((repo: string) => HubInstall | undefined) | undefined;
  /** Aborts the requests of a stopping studio. */
  signal?: AbortSignal | undefined;
  /** The pause after a failed call that names none; a minute by default. */
  retryMs?: number | undefined;
}

/** The Hugging Face door: rows of the list and of a wide search, the background reader of the rows shown, a repo's page. */
export interface DiffusionHub {
  /**
   * The rows of the studio's list: what runs or can be chosen, without waiting for the network (the cache, even an old one; a list that is
   * being fetched arrives through `changed`). With `search`, what Hugging Face finds for the text, the repos that cannot run included
   * (this one waits for the answer).
   */
  rows(input: { search?: string | undefined; budget: MemoryBudget }): Promise<HubRows>;
  /** Hands the repos of the rows shown now, whose files or headers are not read yet, to the background reader; they replace the repos the reader still waits for from the view before. */
  fill(repos: readonly string[]): void;
  /**
   * One repo's page. Reads the repo's headers it needs (the biggest model files) before it answers.
   * @throws {AppError} `CONFLICT` (`details.reason`: `offline` | `rate-limited` | `gated`) with nothing cached to show.
   */
  page(input: { repo: string; budget: MemoryBudget; thumbs: ThumbIndex }): Promise<HubPage>;
  /**
   * What a press on «Встановити» installs: the record of the repo's file at the commit its page was read at, judged afresh; nothing is written.
   * @throws {AppError} `CONFLICT` (`details.reason`: `stale` | `not-runnable` | `installed` | `gated`, or `offline` | `rate-limited`),
   * `NOT_FOUND` for a file the repo lacks.
   */
  plan(input: HubInstallInput): Promise<HubInstallPlan>;
  /** Resolves when the background reader has nothing queued or running. */
  settled(): Promise<void>;
  /** Aborts the reader's requests and waits for its workers. */
  stop(): Promise<void>;
}

/** The key the background reader announces its changes under. */
const FILL_KEY = 'diffusion';

/**
 * Builds the Hugging Face door over its ports: the list source (the most downloaded repos and the families' lists, cached), the rows built from
 * what the cache holds, the background reader that fills the rows the user sees, and the page of one repo.
 */
export function makeDiffusionHub(deps: DiffusionHubDeps): DiffusionHub {
  const source = makeDiffusionListSource({
    client: deps.client,
    cache: deps.cache,
    clock: deps.clock,
    bases: () => familyBases(deps.family().entries),
    ...(deps.retryMs === undefined ? {} : { retryMs: deps.retryMs }),
  });
  /** What changed: the whole list (it arrived), or only these repos (the reader read them). */
  const changed = (repos?: readonly string[]): void => {
    rows.bump(repos);
    // a list or a read that ends after the studio began to stop announces nothing: its event bus may be closed
    if (deps.signal?.aborted !== true) {
      deps.changed();
    }
  };
  const rows = makeHubRows({
    ...deps,
    source,
    changed: () => {
      changed();
    },
  });
  const filler = makeHubFiller<string, HubRepoRaw, LocalRead>({
    client: deps.client,
    clock: deps.clock,
    timers: deps.timers,
    onChanged: (_key, repos) => {
      changed(repos);
    },
    loader: (signal) => makeDiffusionLoader({ ...deps, signal }),
    headerFiles: (record) => headerTargets(record.repo, deps.family().minModelBytes),
  });
  const loader = makeDiffusionLoader(deps);
  return {
    rows: (input) => rows.rows(input),
    page: makeHubPage(deps, loader),
    plan: makeHubInstallPlan({ ...deps, installed: deps.installed ?? (() => undefined) }, loader),
    fill: (repos) => {
      // a gated repo is not read before its token is stored: its files are refused to an anonymous call
      const wanted = repos.flatMap((id) => {
        const raw = rows.listed(id);
        return raw === undefined || keyOf(raw, deps.keySet) !== undefined ? [] : [raw];
      });
      // an empty view too: it drops what the view before it left waiting
      filler.enqueue(FILL_KEY, wanted);
    },
    settled: () => filler.settled(),
    stop: () => filler.stop(),
  };
}
