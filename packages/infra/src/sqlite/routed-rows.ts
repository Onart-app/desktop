import { mergeLists } from './routing.ts';

import type { Routing } from './routing.ts';
import type {
  AssetRepository,
  JobRepository,
  PickJournal,
  ThreadRepository,
  TurnFeed,
  TurnRepository,
} from '@onart/core';

/** The thread repository over both databases: a thread is where its project is. */
export const routeThreads = (routing: Routing): ThreadRepository => ({
  findById: (id) => routing.first((stores) => stores.threads.findById(id)),
  findBySlug: (projectId, slug) => routing.ofProject(projectId).threads.findBySlug(projectId, slug),
  insert: (thread) => {
    routing.ofProject(thread.projectId).threads.insert(thread);
  },
});

/** The turn repository over both databases: a turn is where its project is. */
export const routeTurns = (routing: Routing): TurnRepository => ({
  insert: (turn) => {
    routing.ofProject(turn.projectId).turns.insert(turn);
  },
  appendJobs: (id, jobIds) => {
    const turn = routing.first((stores) => stores.turns.findById(id));
    if (turn !== undefined) {
      routing.ofProject(turn.projectId).turns.appendJobs(id, jobIds);
    }
  },
  findById: (id) => routing.first((stores) => stores.turns.findById(id)),
  listByThread: (threadId) => routing.ofThread(threadId).turns.listByThread(threadId),
  newestGenerateBy: (threadId, author) =>
    routing.ofThread(threadId).turns.newestGenerateBy(threadId, author),
});

/** The feed of turns over both databases: a page is of one project, so of one database. */
export const routeTurnFeed = (routing: Routing): TurnFeed => ({
  page: (filter) => routing.ofProject(filter.projectId).turnFeed.page(filter),
});

/** The asset repository over both databases: an asset is where its project is; a path is looked up in both. */
export const routeAssets = (routing: Routing): AssetRepository => ({
  insert: (asset) => {
    routing.ofProject(asset.projectId).assets.insert(asset);
  },
  findById: (id) => routing.first((stores) => stores.assets.findById(id)),
  findByHash: (projectId, sha256) =>
    routing.ofProject(projectId).assets.findByHash(projectId, sha256),
  listByProject: (projectId) => routing.ofProject(projectId).assets.listByProject(projectId),
  findByPath: (path) => routing.every().flatMap((stores) => stores.assets.findByPath(path)),
  reparent: (id, projectId, path, pending) => {
    routing.ofProject(projectId).assets.reparent(id, projectId, path, pending);
  },
  markMove: (id, move) => {
    const held = routing.every().find((stores) => stores.assets.findById(id) !== undefined);
    (held ?? routing.studio).assets.markMove(id, move);
  },
  pendingMove: (id) => routing.first((stores) => stores.assets.pendingMove(id)),
  listMoves: () => routing.every().flatMap((stores) => stores.assets.listMoves()),
  remove: (id) => {
    const held = routing.first((stores) => stores.assets.findById(id));
    if (held !== undefined) {
      routing.ofProject(held.projectId).assets.remove(id);
    }
  },
});

/**
 * The pick journal over both databases: an entry is where its frame is, a read of a project or a thread is of the
 * database that holds it. `seq` is one database's own numbering, so a read that names neither (nobody makes one: `picks.list`
 * always names a project) has no order across the two and is the studio's alone, on purpose.
 */
export const routePickJournal = (routing: Routing): PickJournal => {
  const holding = (scope: NonNullable<Parameters<PickJournal['newestSeq']>[0]> = {}) =>
    scope.threadId !== undefined
      ? routing.ofThread(scope.threadId)
      : scope.projectId !== undefined
        ? routing.ofProject(scope.projectId)
        : routing.studio;
  return {
    append: (draft) => routing.ofFrame(draft.frameId).pickJournal.append(draft),
    list: (filter) => holding(filter).pickJournal.list(filter),
    newestSeq: (scope) => holding(scope).pickJournal.newestSeq(scope),
  };
};

/**
 * The job repository over both databases: a job is where its project is. A list that names no project, thread or
 * turn merges both newest first (the scheduler's sweeps, the queue status); `normalOnly` is the studio's alone.
 */
export const routeJobs = (routing: Routing): JobRepository => ({
  insert: (record) => {
    routing.ofProject(record.job.projectId).jobs.insert(record);
  },
  update: (job) => {
    routing.ofProject(job.projectId).jobs.update(job);
  },
  joinCard: (id, cardId) => {
    const home = routing.first((stores) =>
      stores.jobs.findById(id) === undefined ? undefined : stores,
    );
    home?.jobs.joinCard(id, cardId);
  },
  findById: (id) => routing.first((stores) => stores.jobs.findById(id)),
  findRecord: (id) => routing.first((stores) => stores.jobs.findRecord(id)),
  list: (filter) => {
    const lists = routing.scoped(filter).map((stores) => stores.jobs.list(filter));
    const merged = mergeLists(lists, (a, b) => a.createdAt >= b.createdAt);
    return filter.limit === undefined ? merged : merged.slice(0, filter.limit);
  },
});
