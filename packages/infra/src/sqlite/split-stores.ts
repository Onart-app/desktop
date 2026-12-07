import { makeSqliteAssets } from './asset-repository.ts';
import { makeSqliteFrames } from './frame-repository.ts';
import { makeSqliteJobs } from './job-repository.ts';
import { makeSqlitePickJournal } from './pick-journal.ts';
import { makeSqliteProjectActivity } from './project-activity.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteSessionTraces } from './session-traces.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteTurnFeed } from './turn-feed.ts';
import { makeSqliteTurns } from './turn-repository.ts';
import { makeSqliteWorkspaces } from './workspace-repository.ts';

import type {
  AssetRepository,
  FrameRepository,
  JobRepository,
  PickJournal,
  ProjectActivity,
  ProjectRepository,
  SessionTraces,
  ThreadRepository,
  TurnFeed,
  TurnRepository,
  WorkspaceRepository,
} from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

/**
 * The repositories whose tables the anonymous session owns in its own database: workspaces (its anonymous row),
 * projects, threads, turns, jobs, frames, assets, the pick journal, events. One database's share of them, or the routing of
 * both (`routeStores`). Every other table (profiles, presets, agent calls, origins, `studio_meta`) is read from `studio.db`
 * alone and is no part of this.
 */
export interface SplitStores {
  readonly workspaces: WorkspaceRepository;
  readonly projects: ProjectRepository;
  readonly projectActivity: ProjectActivity;
  readonly threads: ThreadRepository;
  readonly turns: TurnRepository;
  readonly turnFeed: TurnFeed;
  readonly jobs: JobRepository;
  readonly frames: FrameRepository;
  readonly pickJournal: PickJournal;
  readonly assets: AssetRepository;
  /** The stored events of a workspace, and the write-ahead log (of a file database). */
  readonly traces: SessionTraces;
}

/** The split stores over one database. */
export const makeSplitStores = (db: DatabaseSync): SplitStores => ({
  workspaces: makeSqliteWorkspaces(db),
  projects: makeSqliteProjects(db),
  projectActivity: makeSqliteProjectActivity(db),
  threads: makeSqliteThreads(db),
  turns: makeSqliteTurns(db),
  turnFeed: makeSqliteTurnFeed(db),
  jobs: makeSqliteJobs(db),
  frames: makeSqliteFrames(db),
  pickJournal: makeSqlitePickJournal(db),
  assets: makeSqliteAssets(db),
  traces: makeSqliteSessionTraces(db),
});
