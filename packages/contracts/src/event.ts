import { z } from 'zod';

import { ActDownloadEventSchema } from './active-downloads.ts';
import { AgentCallSchema, AgentStatusSchema } from './agent.ts';
import { BoardChangeSchema } from './board.ts';
import { CollectionChangeSchema } from './collection.ts';
import { EnvironmentStatusSchema } from './environment.ts';
import { TimestampSchema, WorkspaceIdSchema } from './ids.ts';
import {
  FrameMainChangedSchema,
  FrameSchema,
  FramesReorderedSchema,
  FramesUpdatedSchema,
} from './frame.ts';
import { FolderMoveStatusSchema, GalleryMoveStatusSchema } from './gallery.ts';
import { JobSchema, QueueStatusSchema } from './job.ts';
import { LibraryChangeSchema } from './library.ts';
import { MemoryChangedEventSchema } from './memory.ts';
import { HelperDownloadEventSchema, HelperHubChangedSchema } from './helper-hub.ts';
import { LlmDownloadEventSchema, LlmHubChangedSchema, LlmServerStatusSchema } from './llm-hub.ts';
import { LoraDownloadEventSchema, LoraHubChangedSchema } from './lora-hub.ts';
import { ModelDownloadEventSchema, ModelFilesChangedSchema } from './model-files.ts';
import { PickChangeSchema } from './pick.ts';
import { ProjectDeletedSchema, ProjectSchema } from './project.ts';
import { ReportStatusSchema } from './report.ts';
import { SettingsSchema } from './settings.ts';
import { StorageChangedSchema } from './storage.ts';
import { EngineStatusSchema, GpuStatusSchema } from './system.ts';
import { ThreadSchema } from './thread.ts';
import { TransferStatusSchema } from './transfer.ts';
import { TurnSchema } from './turn.ts';
import { UiCommandEventSchema } from './ui.ts';
import { UpdateStatusSchema } from './update.ts';
import { WorkspaceChangeSchema } from './workspace.ts';

/** The events of the work itself: jobs, frames, turns, the queue and the status of the parts that run it. */
const WORK_EVENTS = [
  'job.updated',
  'frame.created',
  'frame.updated',
  'frame.mainChanged',
  'frames.reordered',
  'pick.changed',
  'turn.created',
  'turn.updated',
  'queue.status',
  'engine.status',
  'environment.status',
  'update.status',
  'gpu.status',
] as const;

/** The events of the model catalogs and of every long download. */
const DOWNLOAD_EVENTS = [
  'models.download',
  'models.files',
  'models.catalog-changed',
  'loras.download',
  'loras.hub',
  'llm.server',
  'llm.download',
  'llm.hub',
  'helpers.download',
  'helpers.hub',
  'update.download',
  'engine.download',
  'llama.download',
] as const;

/** The events of the studio's own state: memory, moves, the agent, projects, settings, libraries. */
const STUDIO_EVENTS = [
  'memory.changed',
  'gallery.move',
  'folders.move',
  'transfer.status',
  'report.status',
  'agent.mcp',
  'agent.call',
  'project.created',
  'project.updated',
  'project.deleted',
  'thread.created',
  'settings.changed',
  'library.changed',
  'workspace.changed',
  'collection.changed',
  'storage.changed',
  'board.changed',
  'ui.command',
  'stream.reset',
] as const;

/** The event types of the one SSE stream. */
export const EVENT_TYPES = [...WORK_EVENTS, ...DOWNLOAD_EVENTS, ...STUDIO_EVENTS] as const;

/** One event type. */
export type EventType = (typeof EVENT_TYPES)[number];

/**
 * Data of `stream.reset`: the stream cannot give a resuming client what it missed, so the
 * client refetches its state (projects, threads, queue, frames) and then follows the live events.
 */
export const StreamResetSchema = z.object({
  /** The `Last-Event-ID` the client resumed from. */
  requestedAfter: z.int().nonnegative(),
  /** The oldest event the store still keeps; the ones between are gone. */
  oldestKept: z.int().positive(),
});
/** Data of a `stream.reset` event. */
export type StreamReset = z.infer<typeof StreamResetSchema>;

function envelope<const T extends EventType, D extends z.ZodType>(type: T, data: D) {
  return z.object({
    /** Monotonic; the SSE id that `Last-Event-ID` resumes from. */
    id: z.int().positive(),
    type: z.literal(type),
    at: TimestampSchema,
    /**
     * The workspace the event belongs to, set on every event about a project, its threads, turns, frames, jobs and
     * picks; absent on the studio-wide ones. The stream sends an event of an anonymous workspace only to the user's clients.
     */
    workspaceId: WorkspaceIdSchema.optional(),
    data,
  });
}

/**
 * An event: the envelope `{ id, type, at, data }` with `data` typed by
 * `type`. The last 10 000 are kept in SQLite so a client resumes after a reconnect.
 */
export const StudioEventSchema = z.discriminatedUnion('type', [
  envelope('job.updated', JobSchema),
  envelope('frame.created', FrameSchema),
  envelope('frame.updated', FramesUpdatedSchema),
  /** The main version of a card passed to another: the cards in cached lists swap their tile. */
  envelope('frame.mainChanged', FrameMainChangedSchema),
  /** Frames of a project changed places in the user's own order: its frame and turn pages are read again. */
  envelope('frames.reordered', FramesReorderedSchema),
  envelope('pick.changed', PickChangeSchema),
  envelope('turn.created', TurnSchema),
  /** A turn's `jobIds` grew (`generate.more`): the turn as it stands now. */
  envelope('turn.updated', TurnSchema),
  envelope('queue.status', QueueStatusSchema),
  envelope('engine.status', EngineStatusSchema),
  /** The engine environment's state; installing progress is throttled. */
  envelope('environment.status', EnvironmentStatusSchema),
  /** The app's update state changed (a check began or ended): `update.status` as it stands now. */
  envelope('update.status', UpdateStatusSchema),
  envelope('gpu.status', GpuStatusSchema),
  /** One model file's download: progress (throttled) and its end. */
  envelope('models.download', ModelDownloadEventSchema),
  /** Files of «Дифузія» models were deleted or brought back: the file listing and the catalog are read again. */
  envelope('models.files', ModelFilesChangedSchema),
  /** A refresh of the catalog of templates changed what it stores: the catalog is read again. Never sent for a refresh that failed. */
  envelope('models.catalog-changed', z.object({})),
  /** One LoRA file's download from Hugging Face: progress (throttled) and its end. */
  envelope('loras.download', LoraDownloadEventSchema),
  /** The cached Hugging Face LoRA list or details of a model changed (throttled to one per 2 s). */
  envelope('loras.hub', LoraHubChangedSchema),
  /** The helper's llama-server changed state: starting, ready, failed, stopped. */
  envelope('llm.server', LlmServerStatusSchema),
  /** One LLM model file's download from Hugging Face: progress (throttled) and its end. */
  envelope('llm.download', LlmDownloadEventSchema),
  /** The cached Hugging Face LLM list or the models on disk changed (throttled to one per 2 s). */
  envelope('llm.hub', LlmHubChangedSchema),
  /** One helper model's download: progress (throttled) and its end. */
  envelope('helpers.download', HelperDownloadEventSchema),
  /** The lists of helper models or the files in their folders changed (throttled to one per 2 s). */
  envelope('helpers.hub', HelperHubChangedSchema),
  /** One file of the app's update (an installer, its checksum file): progress (throttled) and its end. */
  envelope('update.download', ActDownloadEventSchema),
  /** One archive of the engine's install (ComfyUI, a node pack): progress (throttled) and its end. */
  envelope('engine.download', ActDownloadEventSchema),
  /** One zip of llama.cpp's install: progress (throttled) and its end. */
  envelope('llama.download', ActDownloadEventSchema),
  /** The model memory changed: the whole status and the transition it made. */
  envelope('memory.changed', MemoryChangedEventSchema),
  /** The gallery move's progress (throttled) and its end. */
  envelope('gallery.move', GalleryMoveStatusSchema),
  /** The move of the models or engine folder: its progress (throttled) and its end; the data carries the `kind`. */
  envelope('folders.move', FolderMoveStatusSchema),
  /** A gallery's export or import moved on (throttled) or ended: `transfer.status` as it stands; an import's end tells the lists it added to. */
  envelope('transfer.status', TransferStatusSchema),
  /** The support report moved on (throttled) or ended: `report.status` as it stands. */
  envelope('report.status', ReportStatusSchema),
  /** The MCP server's state changed: off, starting, listening or failed; the data is `agent.status`'s answer. */
  envelope('agent.mcp', AgentStatusSchema),
  /**
   * An agent call began, changed its outcome or made a turn: the call log's row. A hint to refetch `agent.calls` or
   * to put the row on top; the log, not the event store's replay, is the record of calls.
   */
  envelope('agent.call', AgentCallSchema),
  envelope('project.created', ProjectSchema),
  envelope('project.updated', ProjectSchema),
  /** A project and the rows and files it held are gone. */
  envelope('project.deleted', ProjectDeletedSchema),
  envelope('thread.created', ThreadSchema),
  envelope('settings.changed', SettingsSchema),
  envelope('library.changed', LibraryChangeSchema),
  /** A workspace was added, renamed or deleted. */
  envelope('workspace.changed', WorkspaceChangeSchema),
  /** A collection was added, renamed, deleted, or had frames put in or taken out: its list, counts and view are read again. */
  envelope('collection.changed', CollectionChangeSchema),
  /** The disk usage was counted again (on start and after an act that changes it): `storage.usage` is read again. */
  envelope('storage.changed', StorageChangedSchema),
  /** A workspace's board changed (a place, a note, a reset): its sections are read again. */
  envelope('board.changed', BoardChangeSchema),
  /**
   * An agent asks the open window to act (`ui.command`): the window on the PC acts and answers with `ui.reply`. It stays in the store
   * like any event, so a window ignores one older than `UI_COMMAND_MAX_AGE_MS` and a resumed stream replays nothing.
   */
  envelope('ui.command', UiCommandEventSchema),
  /**
   * Synthetic and per client: never stored, never replayed. Its `id` is the newest stored id,
   * so the client's next `Last-Event-ID` resumes right after the state it is about to refetch.
   */
  envelope('stream.reset', StreamResetSchema),
]);
/** An event of the studio's stream. */
export type StudioEvent = z.infer<typeof StudioEventSchema>;
