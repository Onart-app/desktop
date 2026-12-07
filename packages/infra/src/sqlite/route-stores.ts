import { routeFrames } from './routed-frames.ts';
import { routeProjectActivity, routeProjects, routeWorkspaces } from './routed-projects.ts';
import {
  routeAssets,
  routeJobs,
  routePickJournal,
  routeThreads,
  routeTurnFeed,
  routeTurns,
} from './routed-rows.ts';
import { makeRouting } from './routing.ts';

import type { SplitStores } from './split-stores.ts';

/**
 * The split stores over `studio.db` and the anonymous session's database. The result runs the
 * same repositories, so no SQL is written twice: a lookup asks the session's database first and an id it does not hold is
 * the studio's, an insert goes where its project lives, a list that names no project, thread, turn or workspace merges both
 * in the repository's own order. `session()` is the session's stores while its database is open; while it is not, every call
 * is the studio's. A write of the session's own rows (its anonymous workspace) with no database open is refused, never
 * made in `studio.db`.

 * Every method of every repository is spelled out in `routed-*.ts` (none is inherited from a store), so a method a port
 * gains does not compile until it says where it goes. The stores routed are the tables the session owns (`SplitStores`);
 * the rest of the schema (profiles, presets, agent calls, origins, `studio_meta`) is read from `studio.db` alone.
 */
export const routeStores = (
  studio: SplitStores,
  session: () => SplitStores | undefined,
): SplitStores => {
  const routing = makeRouting(studio, session);
  return {
    workspaces: routeWorkspaces(routing),
    projects: routeProjects(routing),
    projectActivity: routeProjectActivity(routing),
    threads: routeThreads(routing),
    turns: routeTurns(routing),
    turnFeed: routeTurnFeed(routing),
    jobs: routeJobs(routing),
    frames: routeFrames(routing),
    pickJournal: routePickJournal(routing),
    assets: routeAssets(routing),
    traces: {
      forgetEvents: (workspaceId) =>
        routing.every().reduce((sum, stores) => sum + stores.traces.forgetEvents(workspaceId), 0),
      // the session's database is in memory and keeps no log: only the studio's file has one to fold
      checkpoint: () => studio.traces.checkpoint(),
    },
  };
};
