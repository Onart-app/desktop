import { resolve } from 'node:path';

import {
  ANONYMOUS_FOLDER,
  makeFrameBytes,
  makeFolderCheck,
  makeFolderGone,
  makeFrameLock,
  makeSessionPictures,
} from '@onart/core';
import {
  makeFrameFiles,
  makeImageTranscoder,
  makeSessionFolders,
  makeSessionKey,
  makeSessionSlot,
  makeSplitStores,
  makeSqliteAgentCalls,
  makeSqliteSpend,
  makeSqliteBoard,
  makeSqliteCollections,
  makeSqliteGalleryStore,
  makeSqlitePresets,
  makeSqliteProfiles,
  makeSqliteStudioMeta,
  probeFolder,
  routeStores,
  systemClock,
  systemTimers,
} from '@onart/infra';

import { openAreaPictures } from './area-pictures.ts';

import type { SessionSlot, SplitStores, StudioDatabase } from '@onart/infra';
import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';

/** The anonymous session's database, with the stores over it: opened by `anonymous.start`, closed by its purge. */
export type SessionStores = SessionSlot<SplitStores>;

/**
 * The SQLite repositories and the file side, over one open database and the anonymous session's, which is closed until
 * `anonymous.start` opens it. The tables the session owns (`SplitStores`) are routed between the two: the user's
 * clients and the use cases see both, and what an agent may see is judged by `anonymous-scope`, as before. Every other table
 * is read from `studio.db` alone.
 */
export const openStores = (
  database: StudioDatabase,
  { dataDir }: Pick<StudioConfig, 'dataDir'>,
  layout: Pick<RuntimeLayout, 'migrationsDir' | 'mode'>,
) => {
  const { db } = database;
  // the clock stamps the session database's migrations; its schema is the layout's migrations folder
  const session: SessionStores = makeSessionSlot({
    clock: systemClock,
    migrationsDir: layout.migrationsDir,
    build: makeSplitStores,
  });
  const { traces, ...split } = routeStores(makeSplitStores(db), () => session.current()?.built);
  // no text file is written under `<dataDir>/anonymous`: the session's files are sealed containers
  const files = makeFrameFiles({ sealedFolder: resolve(dataDir, ANONYMOUS_FOLDER) });
  const folders = makeFolderCheck({ probe: probeFolder, clock: systemClock, timers: systemTimers });
  const transcoder = makeImageTranscoder();
  const sessionKey = makeSessionKey();
  const sessionPictures = makeSessionPictures({
    key: sessionKey,
    workspaces: split.workspaces,
    folders: makeSessionFolders(dataDir),
    transcoder,
    files,
  });
  return {
    ...split,
    agentCalls: makeSqliteAgentCalls(db),
    // the record of the cloud models' paid calls: studio.db alone (a remote model never runs in the anonymous session)
    spend: makeSqliteSpend(db),
    // the anonymous session's events and the write-ahead log, wiped by its purge
    sessionTraces: traces,
    // the session's database: opened by its start, closed by its purge
    session,
    // the gallery's moves and the data folder's rewrite: the session's project lies outside the gallery, so `studio.db` alone
    gallery: makeSqliteGalleryStore(db),
    // the user's named selections of frames: studio.db alone (the anonymous session keeps none)
    collections: makeSqliteCollections(db),
    // the board's places and notes: studio.db alone (the anonymous session has no board)
    boards: makeSqliteBoard(db),
    // key-value facts of the studio: the panel's draft of each workspace lives here (studio.db alone, the session keeps none)
    meta: makeSqliteStudioMeta(db),
    profiles: makeSqliteProfiles(db),
    presets: makeSqlitePresets(db, systemClock),
    // what each area pass drew, for an agent: a development layout only, never the anonymous session's
    areaPictures: openAreaPictures(layout, { dataDir }),
    files,
    // the kept answers of «is this project's folder there»: `projects.list` reads them, a generate asks the disk afresh
    folders,
    folderGone: makeFolderGone({
      folders,
      activity: split.projectActivity,
      workspaces: split.workspaces,
    }),
    transcoder,
    // the lock of every frame writer: the frame actions and a job's new version of a card run under it
    frameLock: makeFrameLock(),
    // the key of the session's pictures: opened by `anonymous.start`, forgotten by its purge
    sessionKey,
    // the one place a session picture is sealed and opened, and the one reader of stored pictures
    sessionPictures,
    frameBytes: makeFrameBytes({
      transcoder,
      projects: split.projects,
      workspaces: split.workspaces,
      session: sessionPictures,
    }),
  };
};

/** What `openStores` returns: every repository and the frame files. */
export type Stores = ReturnType<typeof openStores>;
