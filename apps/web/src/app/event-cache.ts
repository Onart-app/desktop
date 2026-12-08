import { applyAgentEvent } from '../entities/agent/index.ts';
import { diffusionKeys, refetchDiffusion } from '../entities/diffusion/index.ts';
import { downloadFeedOf, patchDownloads } from '../entities/downloads/index.ts';
import {
  failedJobLine,
  followUpdatedFrames,
  isOwnSeed,
  patchJobs,
  putCreatedFrame,
  swapMain,
} from '../entities/frame/index.ts';
import { refetchLlmHub } from '../entities/llm/index.ts';
import { refetchLoraHub } from '../entities/lora/index.ts';
import { fixedRefusalOfError } from '../entities/memory/index.ts';
import { projectDeletedKeys, sideOf } from '../entities/project/index.ts';
import { followFileAct } from '../entities/transfer/index.ts';

import { HUB_DOWNLOAD_ENDS, notify, shownSide } from '../shared/lib/index.ts';
import { patchMove } from './event-cache-moves.ts';
import { applyHubEvent } from './hub-events.ts';

import type { DownloadFeed } from '../entities/downloads/index.ts';
import type { HelperDownloadNotes } from '../entities/helpers/index.ts';
import type { LlmDownloadNotes } from '../entities/llm/index.ts';
import type { LoraDownloadNotes } from '../entities/lora/index.ts';
import type { StudioQueries } from '../shared/api/index.ts';
import type {
  AgentCall,
  EventType,
  Frame,
  Job,
  ModelDownloadEvent,
  ModelMemory,
  ModelTargetFiles,
  Side,
  StudioEvent,
  SystemStatus,
  Turn,
} from '@onart/contracts';
import type { QueryClient, QueryKey } from '@tanstack/vue-query';

/**
 * The queries each event type makes stale (lazily: building a key touches the client). A type that
 * `applyEvent` handles another way (a status patch, the model, hub and agent events, `stream.reset`) has no row; the
 * test of this file lists every `EVENT_TYPES` entry on one side or the other.
 */
export const invalidatedBy: Readonly<
  Partial<Record<EventType, (orpc: StudioQueries) => readonly QueryKey[]>>
> = {
  'job.updated': (orpc) => [orpc.jobs.key()],
  // a new frame is put on top of the gallery's lists, or takes its card's tile, by `patchGallery`; only the counts and the groups refetch
  // (and the projects' counts and activity:`projects.list` carries both)
  // (and what a workspace holds, which the delete dialog counts: `workspaces.contents`)
  // (and the history of its card: `frames.versions`)
  // (and the open viewer's record, `frames.get`: a version that takes the card's main arrives only as this event, and the marks moved with the main, as in `frame.mainChanged`)
  'frame.created': (orpc) => [
    orpc.frames.list.key({ type: 'query' }),
    orpc.frames.versions.key(),
    orpc.frames.get.key(),
    orpc.turns.key(),
    orpc.projects.list.key(),
    orpc.workspaces.contents.key(),
  ],
  // the main of a card passed to another version: the tile is swapped in the lists by `patchGallery`; the history, the
  // groups (which stand a card under its oldest row and show its main) and the projects' counts are read again; the marks moved with
  // the main, so the open viewer's records of both versions (`frames.get`) are read again too
  'frame.mainChanged': (orpc) => [
    orpc.frames.versions.key(),
    orpc.frames.get.key(),
    orpc.turns.key(),
    orpc.projects.list.key(),
  ],
  // (and a collection's count of active frames: a trash, a restore or a purge changes it and sends no `collection.changed`)
  // (the records of single frames, `frames.get`, are read again by `invalidateRecords` only for the ids the event names)
  // (the gallery's lists are patched from the frames the event carries, `followUpdatedFrames`; an event that names ids only, a move or a purge, reads them again: `invalidateFor`)
  'frame.updated': (orpc) => [
    orpc.frames.versions.key(),
    orpc.turns.key(),
    orpc.projects.list.key(),
    orpc.workspaces.contents.key(),
    orpc.collections.key(),
  ],
  'turn.created': (orpc) => [orpc.threads.key(), orpc.turns.key(), orpc.projects.list.key()],
  'turn.updated': (orpc) => [orpc.threads.key(), orpc.turns.key(), orpc.projects.list.key()],
  // the user's own order changed: the pages of the gallery and of the groups are read again, in the new order
  'frames.reordered': (orpc) => [orpc.frames.key(), orpc.turns.key()],
  'pick.changed': (orpc) => [orpc.picks.key()],
  // the frames too: one that came back from the trash changes what its trashed frames say of it (`projectDeleted`)
  'project.created': (orpc) => [
    orpc.projects.key(),
    orpc.frames.key(),
    orpc.workspaces.contents.key(),
    orpc.collections.key(),
  ],
  'project.updated': (orpc) => [orpc.projects.key(), orpc.workspaces.contents.key()],
  // a deleted project takes its frames, turns, picks, threads and jobs with it (the list is `entities/project`'s), and their places in collections
  'project.deleted': (orpc) => [
    ...projectDeletedKeys(orpc),
    orpc.workspaces.contents.key(),
    orpc.collections.key(),
  ],
  'thread.created': (orpc) => [orpc.threads.key()],
  // a workspace was added, renamed, deleted or took a project, or the anonymous session began or ended (anywhere): the head's menu and name follow, and so do the favourites and trashed counts and views, and the top bar's «Анонімно»
  // (and its collections, which go with a deleted workspace)
  'workspace.changed': (orpc) => [
    orpc.workspaces.key(),
    orpc.frames.key(),
    orpc.anonymous.key(),
    orpc.collections.key(),
  ],
  // a collection was added, renamed, deleted, or had frames put in or taken out: its list and counts, and the view of its frames
  'collection.changed': (orpc) => [orpc.collections.key(), orpc.frames.key()],
  // the disk usage was counted again (on start, after a download, a delete, a trash emptied): what takes the disk is read again
  'storage.changed': (orpc) => [orpc.storage.key()],
  // a workspace's board changed (a place, a note, a reset): its sections are read again
  'board.changed': (orpc) => [orpc.board.key()],
  // a refresh of the catalog of templates changed its rows (a template the index added, a reason): the «Моделі зображень» catalog
  'models.catalog-changed': (orpc) => diffusionKeys(orpc),
  // the user's profiles and saved prompts: the panel's menu and chips follow edits made elsewhere (the CLI)
  'library.changed': (orpc) => [orpc.profiles.key(), orpc.presets.key()],
  // the settings page's sections follow a change made anywhere (another tab, the CLI)
  // (the «Асистент» section's models and server follow it too: a pick or a parameter changes what they say)
  // (and `memory.status`: a text encoder's variant decides whether its chip may offer the processor)
  // (`system.status` carries the user's «Обслуговування», which the top bar's pill shows)
  // (and the «Моделі зображень» catalog and `models.list`: a variant pick moves the chosen set, a model's parameters move its card and the panel)
  // (and the lists and pages of the LoRA, LLM and helper catalogs: a stored Hugging Face token unlocks a gated repo's download)
  'settings.changed': (orpc) => [
    orpc.settings.key(),
    orpc.system.status.key(),
    orpc.llm.installed.key(),
    orpc.llm.server.key(),
    orpc.memory.status.key(),
    orpc.loras.hubList.key(),
    orpc.loras.hubDetail.key(),
    orpc.llm.hubList.key(),
    orpc.llm.hubDetail.key(),
    orpc.helpers.list.key(),
    orpc.helpers.detail.key(),
    ...diffusionKeys(orpc),
  ],
};

/** The frame ids a `frame.updated` event names, or null when it names none. */
function updatedIds(event: StudioEvent): ReadonlySet<string> | null {
  const ids: unknown = event.type === 'frame.updated' ? event.data.ids : undefined;
  return Array.isArray(ids) && ids.length > 0 ? new Set(ids as string[]) : null;
}

/** The frame id a cached `frames.get` query was made for (its key is `[path, { type, input: { id } }]`). */
function recordIdOf(queryKey: QueryKey): unknown {
  const state: unknown = queryKey[1];
  const input: unknown =
    typeof state === 'object' && state !== null && 'input' in state ? state.input : undefined;
  return typeof input === 'object' && input !== null && 'id' in input ? input.id : undefined;
}

/**
 * Reads the single-frame records (`frames.get`) a `frame.updated` event changed again, and only those: a record of a frame the event does
 * not name stays as it is (a draft's reference records are many, and any frame's vote would read them all). An event that names no id
 * stays broad.
 */
function invalidateRecords(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: StudioEvent,
): void {
  const ids = updatedIds(event);
  void queryClient.invalidateQueries({
    queryKey: orpc.frames.get.key(),
    ...(ids === null ? {} : { predicate: (query) => ids.has(String(recordIdOf(query.queryKey))) }),
  });
}

/**
 * Nothing publishes `memory.changed` when only the count of waiting frames drops (a queue clear), so while a cached memory
 * reading carries the engine-exit alert, a `queue.status` event reads the memory again: the alert row leaves with the queue.
 */
const refetchAlertedMemory = (queryClient: QueryClient, orpc: StudioQueries): void => {
  const queryKey = orpc.memory.status.key({ type: 'query' });
  const alerted = queryClient
    .getQueriesData<ModelMemory>({ queryKey })
    .some(([, memory]) => (memory?.engine?.alert?.waiting ?? 0) > 0);
  if (alerted) {
    void queryClient.invalidateQueries({ queryKey });
  }
};

/** Patches the cached `system.status` (and `environment.status`) with the part an event carries; a cold `system.status` stays cold. */
const patchStatus = (queryClient: QueryClient, orpc: StudioQueries, event: StudioEvent): void => {
  const key = orpc.system.status.key({ type: 'query' });
  const patch = (change: (status: SystemStatus) => SystemStatus): void => {
    queryClient.setQueryData<SystemStatus>(key, (status) => status && change(status));
  };
  switch (event.type) {
    case 'engine.status':
      patch((status) => ({ ...status, engine: event.data }));
      // the extra flags' row says whether the engine runs on other flags: a start or a stop settles that
      void queryClient.invalidateQueries({ queryKey: orpc.settings.key() });
      break;
    case 'queue.status':
      patch((status) => ({ ...status, queue: event.data }));
      refetchAlertedMemory(queryClient, orpc);
      break;
    case 'gpu.status': {
      const before = queryClient.getQueryData<SystemStatus>(key)?.gpu?.totalMb;
      patch((status) => ({ ...status, gpu: event.data }));
      // the catalogs' fit marks, the image catalog's «Пам'ять» filter and its «відеокарту не визначено» follow the card's size: another card (or the first reading) reads them again
      if (before !== event.data.totalMb) {
        refetchDiffusion(queryClient, orpc);
        refetchLlmHub(queryClient, orpc);
        refetchLoraHub(queryClient, orpc);
      }
      break;
    }
    case 'memory.changed':
      // the whole model memory after the change: written, never merged or refetched
      queryClient.setQueriesData(
        { queryKey: orpc.memory.status.key({ type: 'query' }) },
        event.data.status,
      );
      break;
    case 'environment.status':
      // the install's steps arrive as events (a note at most every 500 ms): write them, never refetch
      queryClient.setQueryData(orpc.environment.status.key({ type: 'query' }), event.data);
      break;
    case 'update.status':
      // a check began or ended: the whole state as it stands, written, never refetched
      queryClient.setQueryData(orpc.update.status.key({ type: 'query' }), event.data);
      break;
    case 'gallery.move':
    case 'folders.move':
      patchMove(queryClient, orpc, event);
      break;
    default:
  }
};

/**
 * Writes one `models.download` progress event into the cached file listing as the file's `download` overlay (the
 * listing itself is not refetched for it); a file is found by target, role and `variant` (a role lists one file per
 * variant; post-processing has none); a cold listing stays cold, and a file the listing does not have is left alone.
 */
const patchModelFiles = (
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: ModelDownloadEvent,
): void => {
  const { target, role, variant, state, received, total, percent, run } = event;
  if (state !== 'queued' && state !== 'downloading') {
    return;
  }
  // every cached listing: the bare one (every model's files) and the ones a catalog card asks for by model (the key holds the input)
  queryClient.setQueriesData<ModelTargetFiles[]>(
    { queryKey: orpc.models.files.key({ type: 'query' }) },
    (targets) =>
      targets?.map((one) =>
        one.id === target
          ? {
              ...one,
              files: one.files.map((file) =>
                file.role === role && file.variant?.id === variant
                  ? { ...file, download: { state, received, total, percent, run } }
                  : file,
              ),
            }
          : one,
      ),
  );
};

/** One `models.download` event: the session's notes (failures, the run), the listing's overlay, and the listing fetched again when the file ends. */
const applyModelDownload = (
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: ModelDownloadEvent,
  downloads: DownloadNotes | undefined,
): void => {
  downloads?.note(event);
  patchModelFiles(queryClient, orpc, event);
  // an end of a file: the listing is fetched again (the file is present, missing or damaged now)
  if (HUB_DOWNLOAD_ENDS.has(event.state)) {
    void queryClient.invalidateQueries({ queryKey: orpc.models.files.key() });
    refetchDiffusion(queryClient, orpc);
  }
};

/**
 * The two model-file events. `models.download` goes to `applyModelDownload`; `models.files` (files deleted or brought back)
 * only reads the listing and the «Моделі зображень» catalog again: no download ended, so the session's download facts stay as they
 * are. True when the event was one of them.
 */
const applyModelEvent = (
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: StudioEvent,
  downloads: DownloadNotes | undefined,
): boolean => {
  if (event.type === 'models.download') {
    applyModelDownload(queryClient, orpc, event.data, downloads);
    return true;
  }
  if (event.type === 'models.files') {
    void queryClient.invalidateQueries({ queryKey: orpc.models.files.key() });
    refetchDiffusion(queryClient, orpc);
    // a model came or went: the decoders' «Для: …» names the installed models
    void queryClient.invalidateQueries({ queryKey: orpc.helpers.key() });
    return true;
  }
  return false;
};

/**
 * Keeps the gallery's pages live without refetching them: a new frame goes on top of the lists it
 * belongs to (a new version takes its card's tile, `putCreatedFrame`; a main passed on does the same, `swapMain`), the frames a `frame.updated` carries are patched into every list they are in (`followUpdatedFrames`), and a job's update is written into the cached lists of active jobs. Returns true when the event is fully
 * handled (the job is in the lists), so nothing needs refetching for it.
 */
const patchGallery = (
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: StudioEvent,
): boolean => {
  switch (event.type) {
    case 'frame.created':
      putCreatedFrame(queryClient, orpc, event.data);
      return false;
    case 'frame.mainChanged':
      swapMain(queryClient, orpc, event.data.main);
      return false;
    case 'frame.updated':
      if (event.data.frames !== undefined) {
        followUpdatedFrames(queryClient, orpc, event.data.frames);
      }
      return false;
    case 'job.updated':
      return patchJobs(queryClient, orpc, event.data);
    default:
      return false;
  }
};

/** What `applyEvent` hands the session's download facts to (`useModelDownloadsStore()`). */
export interface DownloadNotes {
  /** Takes one `models.download` event in. */
  note: (event: ModelDownloadEvent) => void;
  /** Forgets the files believed to be running (the stream lost events). */
  reset: () => void;
}

/** What `applyEvent` hands every download event to (`useDownloadsRun()`): the speed and the bytes of the run. */
export interface RunNotes {
  /** Takes one download event in (a catalog's or an act's). */
  note: (feed: DownloadFeed) => void;
  /** Forgets the run (the stream lost events). */
  reset: () => void;
}

/** What `applyEvent` hands a new turn to, to tell the user about an agent's note (`useNoteSignal()`). */
export interface NoteNotes {
  /** Takes one `turn.created` turn in; only a note by an agent counts. */
  note: (turn: Turn) => void;
}

/** What `applyEvent` hands an agent call to, to show that an agent is at work (`useAgentPulse()`). */
export interface AgentNotes {
  /** Takes one `agent.call` row in; only one newer than any heard before counts. */
  note: (call: AgentCall) => void;
}

/** What `applyEvent` hands a new frame to, to tell the user of a version an edit added to a card (`useVersionSignal()`). */
export interface VersionNotes {
  /**
   * Takes one `frame.created` frame in; only an active frame that joins a card that already stood counts, and not a seed of the
   * request that founded the card (`ownSeed`).
   */
  note: (frame: Frame, now?: number, ownSeed?: boolean) => void;
}

/** What `applyEvent` hands a job's update to, to list the work that finished (`useFinishedStore()`). */
export interface FinishedNotes {
  /** Takes one `job.updated` job in; only a job that ended counts. Answers whether it has just been listed. */
  note: (job: Job, side: Side) => boolean;
}

/** What `applyEvent` hands an agent's `ui.command` to: the page's door. */
export interface WindowNotes {
  /** Takes one `ui.command` event in. */
  hear: (event: Extract<StudioEvent, { type: 'ui.command' }>) => void;
}

/** The session's own listeners of events, beside the query cache: the download facts, the agent's notes and the finished work. */
export interface EventListeners {
  /** The queue's list of finished work (`useFinishedStore()`). */
  finished?: FinishedNotes;
  downloads?: DownloadNotes;
  /** The LoRA downloads' facts (`useLoraDownloadsStore()`). */
  loras?: LoraDownloadNotes;
  /** The model downloads' facts (`useLlmDownloadsStore()`). */
  llm?: LlmDownloadNotes;
  /** The helper-model downloads' facts (`useHelperDownloadsStore()`): a failed file's reason. */
  helpers?: HelperDownloadNotes;
  notes?: NoteNotes;
  /** The agents' commands, for the top bar's mark (`useAgentPulse()`). */
  agent?: AgentNotes;
  /** The versions edits added to cards (`useVersionSignal()`). */
  versions?: VersionNotes;
  /** The download run across the four catalogs (`useDownloadsRun()`). */
  run?: RunNotes;
  /** The window's door (`useWindowDoor()`): hears the `ui.command` events. */
  window?: WindowNotes;
}

/** The download events of the four catalogs and of the acts (`update.download`, `engine.download`, `llama.download`) also go to the downloads icon's list (`models.downloads`) and to the run's speed (`entities/downloads`). */
function applyDownloadFeed(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: StudioEvent,
  run: RunNotes | undefined,
): void {
  const feed = downloadFeedOf(event);
  if (feed !== null) {
    run?.note(feed);
    patchDownloads(queryClient, orpc, feed);
  }
}

/** The name of a model as the queue's rows say it: from the cached model list, else its id. */
function modelNameIn(queryClient: QueryClient, orpc: StudioQueries): (id: string) => string {
  const listed = queryClient.getQueryData<readonly { id: string; name: string }[]>(
    orpc.models.list.key({ type: 'query' }),
  );
  return (id) => listed?.find((model) => model.id === id)?.name ?? id;
}

/**
 * A generation that failed also tells the bell: the queue keeps the job and its status, «Сповіщення» gets the message, in the words of
 * the queue's row, led by the failure's word. Said once, when the finished list takes the job in.
 */
function tellFailedJob(job: Job, side: Side, queryClient: QueryClient, orpc: StudioQueries): void {
  notify({
    side,
    text: failedJobLine(
      job,
      job.prompt ?? null,
      modelNameIn(queryClient, orpc),
      fixedRefusalOfError(job.error),
    ),
    tone: 'failed',
  });
}

/** Hands the facts of a note by an agent, of a job's end and of a new version to the listeners that keep them (the toasts, the finished list, the bell). */
function tellListeners(
  event: StudioEvent,
  listeners: EventListeners,
  queryClient: QueryClient,
  orpc: StudioQueries,
): void {
  // the side of a thing is its workspace's, never the screen's: a session job that ends while a normal project shows is the session's
  const side = sideOf(
    event.workspaceId,
    queryClient.getQueryData(orpc.anonymous.status.key({ type: 'query' })),
  );
  if (event.type === 'turn.created') {
    listeners.notes?.note(event.data);
  } else if (event.type === 'job.updated') {
    if (listeners.finished?.note(event.data, side) === true && event.data.state === 'failed') {
      tellFailedJob(event.data, side, queryClient, orpc);
    }
  } else if (event.type === 'frame.created' && side === shownSide.value) {
    // a toast about the other side's card is never raised
    listeners.versions?.note(event.data, Date.now(), isOwnSeed(queryClient, orpc, event.data));
  } else if (event.type === 'agent.call') {
    listeners.agent?.note(event.data);
  }
}

/**
 * The stream cannot say what was missed: everything on screen refetches (the queue's rows among it), and the session's download facts
 * forget the files they believed running (an end among the lost events would keep them alive for the life of the page).
 */
function resetAfterGap(queryClient: QueryClient, listeners: EventListeners): void {
  void queryClient.invalidateQueries();
  listeners.downloads?.reset();
  listeners.run?.reset();
}

/**
 * Turns one server event into query-cache work: status events patch
 * `system.status` in place, `gallery.move` writes `gallery.status` (and its end invalidates the projects, frames, turns and settings), `folders.move` writes `folders.status` (its end invalidates the settings and the system status), `transfer.status` writes `transfer.status` (an import's end invalidates what it added to), `models.download` progress patches the file listing's overlay (and its ends
 * invalidate the listing and the «Моделі зображень» catalog; failures and the run go to `listeners.downloads`), `models.files` (a delete or an undo) invalidates the same two, every download event (the four catalogs' and the acts' `update.download`, `engine.download`, `llama.download`) is also written into `models.downloads` (the top bar's downloads, `entities/downloads`) and goes to `listeners.run`, `loras.download` / `loras.hub` go to `applyLoraEvent` (the hub lists and details; facts to `listeners.loras`), `llm.server` / `llm.download` / `llm.hub` go to `applyLlmEvent` (the server's state is written into `llm.server`; the hub lists and cards are patched and refetched as the LoRA ones; facts to `listeners.llm`), `helpers.download` / `helpers.hub` go to `applyHelperEvent` (the same, over the helper rows; facts to `listeners.helpers`), `agent.mcp` is written into `agent.status` and `agent.call` into the cached call-log pages (`entities/agent`), `settings.changed` also refetches `llm.installed` and `llm.server`, a note by an agent in `turn.created` also goes to `listeners.notes` (the toast «Claude залишив нотатку»), the others invalidate the queries they
 * touch, so whatever is on screen refetches without a reload. `stream.reset` (the stream lost events it cannot replay)
 * makes every query stale.
 */
export function applyEvent(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: StudioEvent,
  listeners: EventListeners = {},
): void {
  if (event.type === 'stream.reset') {
    resetAfterGap(queryClient, listeners);
    return;
  }
  if (event.type === 'ui.command') {
    // an agent asks this window to act: it changes nothing in the cache
    listeners.window?.hear(event);
    return;
  }
  if (event.type === 'transfer.status' || event.type === 'report.status') {
    // a file the studio writes (the gallery's export or import, the support report): written as it stands; an import's end reads what it added to again
    followFileAct(queryClient, orpc, event);
    return;
  }
  patchStatus(queryClient, orpc, event);
  applyDownloadFeed(queryClient, orpc, event, listeners.run);
  tellListeners(event, listeners, queryClient, orpc);
  if (
    applyModelEvent(queryClient, orpc, event, listeners.downloads) ||
    applyHubEvent(queryClient, orpc, event, listeners) ||
    applyAgentEvent(queryClient, orpc, event)
  ) {
    return;
  }
  if (patchGallery(queryClient, orpc, event)) {
    return;
  }
  invalidateFor(queryClient, orpc, event);
}

/** The queries an event leaves stale, by its row in `invalidatedBy`; a frame update first stales the records it names. */
function invalidateFor(queryClient: QueryClient, orpc: StudioQueries, event: StudioEvent): void {
  if (event.type === 'frame.updated') {
    invalidateRecords(queryClient, orpc, event);
    // the pages that only count («Обране», «Кошик», the vote chips) are single queries the patch does not reach: a star, a vote or a trash changes them
    void queryClient.invalidateQueries({
      queryKey:
        event.data.frames === undefined
          ? orpc.frames.list.key()
          : orpc.frames.list.key({ type: 'query' }),
    });
  }
  for (const queryKey of invalidatedBy[event.type]?.(orpc) ?? []) {
    void queryClient.invalidateQueries({ queryKey });
  }
}
