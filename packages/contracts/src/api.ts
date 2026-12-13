import { eventIterator } from '@orpc/contract';
import { z } from 'zod';

import { anonymousProcedures } from './api-anonymous.ts';
import { base } from './api-base.ts';
import { frameHistoryProcedures } from './api-frame-history.ts';
import {
  helpersProcedures,
  llmProcedures,
  lorasProcedures,
  modelsProcedures,
} from './api-catalogs.ts';
import { boardProcedures } from './api-board.ts';
import { collectionsProcedures } from './api-collections.ts';
import { cloudProcedures } from './api-cloud.ts';
import { storageProcedures, transferProcedures } from './api-storage.ts';
import { updateProcedures } from './api-update.ts';
import { reportProcedures } from './api-report.ts';
import { draftProcedures } from './api-draft.ts';
import { uiProcedures } from './api-ui.ts';
import { httpsProcedures } from './api-https.ts';
import { looksProcedures } from './api-looks.ts';
import {
  AgentCallsInputSchema,
  AgentCallsResultSchema,
  AgentReportInputSchema,
  AgentReportResultSchema,
  AgentSkillSchema,
  AgentStatusSchema,
} from './agent.ts';
import { AssetImportInputSchema, AssetSchema, AssetUploadInputSchema } from './asset.ts';
import { FrameSizeInputSchema, FrameSizeSchema } from './frame-size.ts';
import { EnvironmentActInputSchema, EnvironmentStatusSchema } from './environment.ts';
import { StudioEventSchema } from './event.ts';
import { SkipResultSchema } from './skip.ts';
import { foldersProcedures, galleryProcedures } from './api-folders.ts';
import {
  FramesArrangedSchema,
  FramesArrangeInputSchema,
  FramesChangedSchema,
  FramesCommentInputSchema,
  FramesCropInputSchema,
  FramesCropResultSchema,
  FramesDetachInputSchema,
  FramesFavoriteInputSchema,
  FramesIdsInputSchema,
  FramesImportInputSchema,
  FramesImportResultSchema,
  FramesMoveInputSchema,
  FramesOrderInputSchema,
  FramesPurgedSchema,
  FramesPurgeInputSchema,
  FramesRestoreInputSchema,
  FramesSetMainInputSchema,
  FramesTrashInputSchema,
  FramesVoteInputSchema,
  FrameSchema,
  FrameStatusSchema,
  MAX_FRAMES_PER_CALL,
} from './frame.ts';
import {
  CollectionIdSchema,
  FrameIdSchema,
  JobIdSchema,
  PresetIdSchema,
  ProfileIdSchema,
  ProjectIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
  WorkspaceIdSchema,
} from './ids.ts';
import { JobSchema, JobsListInputSchema, QueueStatusSchema } from './job.ts';
import {
  PresetRenameInputSchema,
  PresetReorderInputSchema,
  PresetRestoreResultSchema,
  PresetSaveInputSchema,
  PresetSaveResultSchema,
  PresetSchema,
  PresetsListInputSchema,
  PresetUpdateInputSchema,
  ProfileRenameInputSchema,
  ProfileSaveInputSchema,
  ProfilesListInputSchema,
  ProfileUpdateInputSchema,
  SavedProfileSchema,
} from './library.ts';
import { OpenedSchema, OpenFolderInputSchema } from './model-delete.ts';
import {
  MemoryActResultSchema,
  MemoryCancelInputSchema,
  MemoryCancelResultSchema,
  MemoryLoadInputSchema,
  MemoryPartKeySchema,
  MemoryStatusInputSchema,
  MemoryUnloadInputSchema,
  ModelMemorySchema,
  RoomSchema,
} from './memory.ts';
import { PathPairSchema } from './paths.ts';
import { VoteFilterSchema } from './pick.ts';
import { PicksListInputSchema, PicksListResultSchema } from './pick-list.ts';
import { PostProcessRequestSchema, StoredPostProcessRequestSchema } from './postprocess.ts';
import {
  PromptCorrectInputSchema,
  PromptCorrectionSchema,
  PromptDescribeInputSchema,
  PromptDescriptionSchema,
  PromptDetailInputSchema,
  PromptDetailSchema,
} from './prompt.ts';
import {
  ProjectAddInputSchema,
  ProjectContentsSchema,
  ProjectDeleteInputSchema,
  ProjectDeletedSchema,
  ProjectEntrySchema,
  ProjectOrderInputSchema,
  ProjectPinInputSchema,
  ProjectsListInputSchema,
  ProjectRelocatedSchema,
  ProjectRelocateInputSchema,
  ProjectRenameInputSchema,
  ProjectSchema,
  ProjectUndeleteInputSchema,
} from './project.ts';
import {
  AuthorKindSchema,
  GenerationRequestSchema,
  MoreFramesInputSchema,
  SeedSchema,
  StoredGenerationRequestSchema,
} from './request.ts';
import { PromptTextsInputSchema, PromptTextsSchema } from './prompt-settings.ts';
import {
  FoldersStatusSchema,
  LLM_TEST_SHAPES,
  SettingsGetResultSchema,
  SettingsSetInputSchema,
  SettingsSetResultSchema,
} from './settings.ts';
import {
  FreeResultSchema,
  HardwareInputSchema,
  HardwareReportSchema,
  HealthSchema,
  LoadInputSchema,
  LoadResultSchema,
  ShutdownInputSchema,
  ShutdownResultSchema,
  StartEngineResultSchema,
  StopEngineResultSchema,
  SystemStatusSchema,
} from './system.ts';
import { ThreadEnsureInputSchema, ThreadSchema } from './thread.ts';
import { TurnSchema } from './turn.ts';
import { TurnsPostInputSchema, TurnsPostResultSchema } from './turn-post.ts';
import {
  TurnListPageSchema,
  TurnSheetInputSchema,
  TurnSheetSchema,
  TurnsListInputSchema,
} from './turn-summary.ts';
import {
  WorkspaceAddInputSchema,
  WorkspaceContentsSchema,
  WorkspaceDeletedSchema,
  WorkspaceDeleteInputSchema,
  WorkspaceMoveProjectInputSchema,
  WorkspaceOrderInputSchema,
  WorkspaceRenameInputSchema,
  WorkspaceSetLookInputSchema,
  WorkspaceSetStorageInputSchema,
  WorkspaceSchema,
} from './workspace.ts';

const byId = <S extends z.ZodType>(id: S) => z.strictObject({ id });

/**
 * What the submit waits for when the model is not in memory (`ifNotLoaded` `wait`): the keys it needs that are
 * not held, the offer the SPA words its button by (`vram` fits, `ram` only, `none`: no room, `room` says why), judged at submit.
 */
export const SubmitWaitingForSchema = z.object({
  keys: z.array(MemoryPartKeySchema),
  offer: z.enum(['vram', 'ram', 'none']),
  room: RoomSchema.optional(),
});

/**
 * Output of `generate.submit`: the new turn, its jobs, and the jobs answered from the cache. `waitingFor` is set
 * when some job went to `waiting_model`.
 */
export const SubmitResultSchema = z.object({
  turnId: TurnIdSchema,
  jobIds: z.array(JobIdSchema),
  cached: z.array(z.object({ jobId: JobIdSchema, frameId: FrameIdSchema })),
  warnings: z.array(z.string()),
  waitingFor: SubmitWaitingForSchema.optional(),
  /**
   * The files the engine reads itself while the jobs run: a loader that takes a link at its load (a «diff» ControlNet,
   * a hypernetwork) cannot be held ahead, so its file is read inside the job and is not in the memory window. A LoRA is left out.
   */
  ownReads: z.array(z.string()).optional(),
});
/** Output of `generate.submit`. */
export type SubmitResult = z.infer<typeof SubmitResultSchema>;

/** Output of `jobs.cancel`: the jobs it stopped (empty when they had all finished). */
export const CancelResultSchema = z.object({ cancelled: z.array(JobIdSchema) });
/** Output of `jobs.cancel`. */
export type CancelResult = z.infer<typeof CancelResultSchema>;

/**
 * Output of `queue.clear`: what the undo needs, one entry per turn that lost jobs, in queue order (the turn whose first
 * cancelled job would have run first comes first). A generation entry (`kind: 'generate'`) carries its request as
 * stored and the seeds of the cancelled jobs, in their order; a post-processing entry (`kind: 'postprocess'`)
 * carries the request as stored (a cut-out or an upscale is sent again as it was).
 */
export const QueueClearResultSchema = z.object({
  turns: z.array(
    z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('generate'),
        turnId: TurnIdSchema,
        request: StoredGenerationRequestSchema,
        seeds: z.array(SeedSchema),
        /**
         * The cancelled jobs made a new version of a card (`Job.cardId`), which the stored request no longer says: the undo sends
         * it again with `asVersion`, so its frame joins the card instead of founding one. Absent for a job that made a card of its own.
         */
        asVersion: z.literal(true).optional(),
      }),
      z.object({
        kind: z.literal('postprocess'),
        turnId: TurnIdSchema,
        request: StoredPostProcessRequestSchema,
      }),
    ]),
  ),
});
/** Output of `queue.clear`. */
export type QueueClearResult = z.infer<typeof QueueClearResultSchema>;

/** The longest text `frames.list` searches by. */
export const FRAME_QUERY_MAX = 200;

/**
 * Input of `frames.list`: filters and an opaque cursor, newest first. No `projectId` means
 * every project of the `workspaceId` («Усе вибране»), or of every workspace the caller may see when that is absent too. Trashed
 * frames are hidden unless asked for: `trashed: true` lists only them (the same as `status: 'trashed'`), `vote` keeps the
 * frames of a set of the three buckets «no vote · liked · disliked» (`unvoted`, `like`, `dislike`, `not-dislike`, `not-like`,
 * `voted`; absent = every frame), `author`
 * only the user's frames or only the agents'.
 */
export const FramesListInputSchema = z
  .strictObject({
    projectId: ProjectIdSchema.optional(),
    /** Only the frames of this workspace's projects; absent: every workspace the caller may see. */
    workspaceId: WorkspaceIdSchema.optional(),
    threadId: ThreadIdSchema.optional(),
    turnId: TurnIdSchema.optional(),
    // a purged frame is in no list: only the two states that have a file can be asked for
    status: FrameStatusSchema.exclude(['purged']).optional(),
    vote: VoteFilterSchema.optional(),
    /** `true`: only the frames in «Обране», across the projects of `workspaceId` when no project is given; `false`: only those not in it. */
    favorite: z.boolean().optional(),
    /** Only the frames in this collection, across every project the frames lie in; newest first, as «Обране». */
    collection: CollectionIdSchema.optional(),
    author: AuthorKindSchema.optional(),
    trashed: z.boolean().optional(),
    /**
     * Only the frames that match this text: every word is a part of the prompt, the model's name or id, the file or the
     * import's name (any letter case), or the whole seed; over the whole list the other filters give; a blank text filters nothing.
     */
    query: z.string().max(FRAME_QUERY_MAX).optional(),
    /**
     * `main` lists one frame per card, its main version (and, in the trash, a version deleted alone); `all` lists every row,
     * versions included. Absent: `main`, except with a `turnId`, which asks what a turn made and gets `all`.
     */
    versions: z.enum(['main', 'all']).optional(),
    limit: z.int().positive().max(MAX_FRAMES_PER_CALL).optional(),
    cursor: z.string().min(1).optional(),
  })
  .refine(
    (input) =>
      input.status === undefined ||
      input.trashed === undefined ||
      (input.status === 'trashed') === input.trashed,
    { message: '`status` and `trashed` ask for different frames', path: ['trashed'] },
  );

/**
 * The one oRPC contract. The server implements it, the
 * SPA and the CLI call it through typed clients, and OpenAPI is generated from it. Every
 * procedure may fail with an `AppError` code from the shared error map.
 */
export const apiContract = {
  system: {
    health: base.output(HealthSchema),
    status: base.output(SystemStatusSchema),
    /**
     * What this PC runs locally (`onart hardware`): the adapters, RAM and OS it was read from, the torch build the engine runs or
     * would be installed with, the tier, the warnings and how each local diffusion model fits. The answer is the last read
     * (it was made at the studio's start and before every install); `refresh` reads the PC again, which costs one or two
     * seconds, unless it was read in the last ten seconds.
     */
    hardware: base.input(HardwareInputSchema).output(HardwareReportSchema),
    /**
     * Stops the studio: listeners, then the database; the process exits 0 (`studio down`). While the anonymous session lives and holds
     * a frame it is refused with `CONFLICT` (`details.reason: 'anonymous'`) unless `force`: a stop purges the session. A
     * session with no frame is ended by the stop.
     */
    shutdown: base.input(ShutdownInputSchema).output(ShutdownResultSchema),
    /**
     * Unloads every engine part out of memory (`onart free`), the alias of `memory.unload` with every engine part as target
     * The LLM is not touched, a pause frees nothing. A part a job or the LLM holds is refused with
     * `CONFLICT` `details.reason` `in-use`; a part queued jobs need is allowed, those jobs go `waiting_model`.
     */
    free: base.output(FreeResultSchema),
    /** Stops every engine that is up, whoever started it (a job, a hand load, `system.startEngine`), and answers the kinds that were up (`onart free --stop`); the next job restarts them. Same `CONFLICT` rule. */
    stopEngine: base.output(StopEngineResultSchema),
    /**
     * Starts the engine process with no job and loads no model; an engine that runs is left as it is. The start waits
     * its turn on the GPU lane behind a running job. `ENGINE_UNAVAILABLE` while the engine is not installed or is being
     * installed. The way back is `system.stopEngine`; PC-only, as that one is.
     */
    startEngine: base.output(StartEngineResultSchema),
    /**
     * Loads one model's parts into VRAM: the alias of `memory.load` with `{ model }` as the target. It
     * answers `{ loaded }` with that model; the parts load through the GPU lane, and `memory.changed` events follow. No
     * `model` is `INVALID_INPUT`: the warm-up guess of 3.54 is gone (no model of the latest job, no first model of
     * `models.list`). The LLM is not touched. PC-only, as before.
     */
    load: base.input(LoadInputSchema).output(LoadResultSchema),
  },
  environment: {
    /** Where the engine environment stands: not installed, installing (the step), installed, needs sync, failed. */
    status: base.output(EnvironmentStatusSchema),
    /**
     * Starts the first install and answers `installing` once the checks passed; the steps then
     * run in the background and `environment.status` events carry them. `INVALID_INPUT` for a
     * missing git or uv, a refused place or low space; `CONFLICT` while another install runs,
     * when it is installed already, or while the engine runs or a job waits. With `engine: 'llama'` it downloads the pinned
     * llama.cpp build when none is there (the answer is the status, whose `llama` is `updating` once the run is accepted; `CONFLICT`
     * while the queue has work). Only this PC.
     */
    install: base.input(EnvironmentActInputSchema.optional()).output(EnvironmentStatusSchema),
    /**
     * The same for a changed lock (`needs-sync`); answers the status at once when nothing differs. With `engine: 'llama'` it
     * brings an older llama.cpp build to the pinned one: the zips are fetched and checked, unpacked beside the folder in use, and the
     * folders switched on the GPU lane with the helper stopped.
     */
    sync: base.input(EnvironmentActInputSchema.optional()).output(EnvironmentStatusSchema),
    /** Stops a running install or sync (only its own child tree; llama.cpp's with `engine: 'llama'`) and answers the status after it. */
    cancel: base.input(EnvironmentActInputSchema.optional()).output(EnvironmentStatusSchema),
  },
  gallery: galleryProcedures,
  folders: foldersProcedures,
  projects: {
    /**
     * Every project in the user's own order: the pinned ones first, each block by its place (`projects.order`;
     * a new project is first under the pinned ones), each with its activity time and its count of frames in the default view (every active frame).
     * `folderMissing` marks a project that holds frames and whose folder is gone; the studio keeps that answer for a few minutes, and `recheck`
     * (a project id) asks the disk again about that project's folder first.
     */
    list: base.input(ProjectsListInputSchema.optional()).output(z.array(ProjectEntrySchema)),
    add: base.input(ProjectAddInputSchema).output(ProjectSchema),
    /**
     * Renames a project: the name only — the slug and the output folder stay. Another project of the same workspace with the same
     * name (any letter case) is `CONFLICT` (`details.reason: 'name-taken'`); the same name answers the
     * project and sends nothing. Emits `project.updated`. Any host.
     */
    rename: base.input(ProjectRenameInputSchema).output(ProjectSchema),
    /**
     * Sends a project to the trash, or with `purge` deletes it for good. Without `purge`: every active frame of the
     * project enters the trash as `frames.trash` takes it (whole cards, one time for the act), the project leaves the panel and
     * its other rows (references, jobs, turns, threads) stay, so `projects.undelete` brings it back; the answer's `trashed` is what
     * `frames.restore` takes for its frames (a card by its main, at most `MAX_FRAMES_PER_CALL` a call). With `purge`: every file a row
     * of it names goes: each frame's image, sidecar and previews (active; the trashed ones stay in the trash for the project's
     * tombstone), its assets in `.onart/refs`, then the folders left empty; files no row names stay; it cannot be undone. `ifEmpty` (the
     * undo of an add) deletes for good too, and only a project that holds nothing: `CONFLICT` (`reason: 'not-empty'`) while it holds
     * a frame or a reference. `NOT_FOUND` for an unknown project (the sandbox is one like any other), `CONFLICT`
     * (`reason: 'busy'`) while a job of the project waits or runs, (`reason: 'moving'`) while the gallery moves,
     * (`reason: 'anonymous'`) for the anonymous session's project without `purge`, (`reason: 'in-use'`) while a job reads a frame
     * it would trash, (`reason: 'unreachable'`, `ids`) with `purge` while files of its frames lie on a drive that is not there (nothing
     * is deleted; `frames.purge` with `forget` ends those rows, and the delete can be tried again), (`reason: 'unreadable'`, `ids`) while a drive of
     * them did not answer (nothing is deleted and nothing can be forgotten). A failure midway keeps the project with what is left; a retry finishes. When it was the last project of its workspace,
     * that workspace gets an empty «Колекція» at once (as `workspaces.add` names it). Emits `frame.updated`, `pick.changed` for the frames moved or purged and `project.deleted`. PC-only;
     * an agent may call it without `purge` and `ifEmpty` only.
     */
    delete: base.input(ProjectDeleteInputSchema).output(ProjectDeletedSchema),
    /**
     * Brings back a project that `projects.delete` sent to the trash: its row returns with its place in the panel
     * and its slug (a free one with `-2`, `-3` … when another project took it since). It never refuses a taken name: the project
     * comes back under the first free `name 2`, `name 3` … and the answer's `name` says which. The frames are not touched: restore
     * them with `frames.restore` by id. `NOT_FOUND` for a project that is not in the trash (never deleted, deleted for good, or its
     * last trashed frame has left the trash since). Emits `project.created`. PC-only.
     */
    undelete: base.input(ProjectUndeleteInputSchema).output(ProjectSchema),
    /**
     * Pins (`pinned: true`, `pinnedAt` = now) or unpins a project; the same state answers the project and
     * sends nothing. `NOT_FOUND` for an unknown project. Emits `project.updated`. Any host.
     */
    pin: base.input(ProjectPinInputSchema).output(ProjectSchema),
    /**
     * Points a project at the folder that now holds its files: nothing moves on disk; the project's
     * root, its frames' and assets' paths, the jobs' paths and the frames' sidecars follow in one rewrite. The answer
     * counts the frames under the old root (`frames`), those whose image exists at the new place (`found`), the sidecars
     * rewritten and the ones that could not be (`failedSidecars`). Calling it with the current root only rewrites each
     * sidecar's `files` from its row (finishing a first run's failed ones). `undo` (the SPA's «Скасувати») takes the last change back without the files check. `NOT_FOUND` for an unknown project,
     * `CONFLICT` (`reason`: `anonymous` for the session's project, `busy` while a job of it waits or runs, `moving` while
     * the gallery moves), `INVALID_INPUT` (`details.reason`: the folder judge's, `overlap` with another project's root or
     * the gallery's trash, `no-files` with `details.frames` when none of its frames is at the new place). Emits
     * `project.updated`. PC-only.
     */
    relocate: base.input(ProjectRelocateInputSchema).output(ProjectRelocatedSchema),
    /**
     * The user's own order of projects: places a project first or last in its section («Закріплені» when
     * `pinned`, else «Колекції») or before / after another project of its workspace and section; `pinned` pins or unpins it.
     * `NOT_FOUND` for an unknown project, `INVALID_INPUT` for an anchor that is the project itself, in another workspace or
     * in the other section. Emits `project.updated` when anything changed. Any host.
     */
    order: base.input(ProjectOrderInputSchema).output(ProjectSchema),
    /** What `projects.delete` with `purge` would take, counted now: active frames, owned references and saved texts. `NOT_FOUND` for an unknown project. Any host. */
    contents: base.input(byId(ProjectIdSchema)).output(ProjectContentsSchema),
  },
  workspaces: {
    /**
     * The workspaces in the user's own order: from the highest `position`, which is shown first, and the anonymous session to the user's own
     * clients only (an agent never sees it). Any host.
     */
    list: base.output(z.array(WorkspaceSchema)),
    /**
     * The user's own order of workspaces: first or last, or before / after another normal workspace. `NOT_FOUND` for an unknown
     * workspace or anchor and for the anonymous session; `INVALID_INPUT` for an anchor that is the workspace itself. A workspace already there
     * answers itself and sends nothing. Emits `workspace.changed` when anything moved. Any host.
     */
    order: base.input(WorkspaceOrderInputSchema).output(WorkspaceSchema),
    /**
     * Adds a normal workspace, last in the order, holding one empty project «Колекція» (the first free `Колекція 2` … when the name is
     * taken): a normal workspace always holds a project. A name another workspace has (any letter case) is `CONFLICT` (`reason: 'name-taken'`).
     * Emits `workspace.changed` and `project.created`.
     */
    add: base.input(WorkspaceAddInputSchema).output(WorkspaceSchema),
    /** Renames a workspace; the same name answers it and sends nothing. `NOT_FOUND` for an unknown one. Emits `workspace.changed`. */
    rename: base.input(WorkspaceRenameInputSchema).output(WorkspaceSchema),
    /**
     * Sets a workspace's icon and/or colour: a field left out stays, `null` puts it back to the default. `NOT_FOUND` for
     * an unknown workspace; `CONFLICT` (`reason: 'anonymous'`) for the anonymous session's. The same look answers the workspace
     * and sends nothing. Emits `workspace.changed`.
     */
    setLook: base.input(WorkspaceSetLookInputSchema).output(WorkspaceSchema),
    /**
     * Sets the folder where a workspace's new projects are made: a folder of the PC, or `root: null` for the
     * default `<gallery>\<folder>`. Projects it already has stay where they are. `NOT_FOUND` for an unknown workspace; `CONFLICT`
     * (`reason: 'anonymous'`) for the session's (it has no place); `INVALID_INPUT` (`details.reason`: the folder judge's, or
     * `overlap`: it lies in a live project's root). The same place answers the workspace and sends nothing. Emits
     * `workspace.changed`. PC-only.
     */
    setStorage: base.input(WorkspaceSetStorageInputSchema).output(WorkspaceSchema),
    /**
     * What `workspaces.delete` would do to a workspace, counted now: its live projects, their active frames, the frames
     * already in the trash (its projects' and its tombstones'), the imported references a purge deletes with the projects, the saved texts
     * of its projects, its «добірки» and the notes of its board (the delete ends them with the workspace), and the
     * projects rooted outside the gallery folder. `NOT_FOUND` for an unknown workspace and for the anonymous session's. Any host.
     */
    contents: base.input(byId(WorkspaceIdSchema)).output(WorkspaceContentsSchema),
    /**
     * Deletes a normal workspace. Without a `fate` only an empty one goes (projects that hold nothing go with it): `CONFLICT` `not-empty` (and
     * `projects`, their slugs; or `trashed`, the frames of its deleted projects still in the trash) while it holds anything. With `fate: { kind: 'purge' }` its
     * projects, frames and trash are deleted for good (each project as `projects.delete` deletes it). With `fate: { kind: 'move',
     * into, keep, trash }` everything goes into the workspace `into`: each project as it is (`keep: 'projects'`, the rows move, the
     * files stay), or every frame into one project named after the workspace (`keep: 'one'`, the files move into its folder, the
     * references with them); the trashed frames move to `into`'s trash (`trash: true`) or are deleted for good. Refused before
     * anything changes: `CONFLICT` `anonymous` (the session's), `last` (the only normal workspace), `busy` (`details.projects`)
     * while a job of a project waits or runs, or a frame that would move is read by one, `root-missing` (`details.projects`: a
     * project's folder is gone while its rows name files in it; `keep: 'one'` only); `NOT_FOUND` for an unknown workspace
     * or `into`; `INVALID_INPUT` when `into` is the workspace itself or `project` is not a live project of `into`. A failure midway leaves
     * a whole state (purged frames purged, moved ones moved, the rest in place, the workspace stays): a second call with the same
     * fate finishes; a failed `one` carries `details.project`, the project to name in `fate.project`. PC-only, the user's
     * alone. Emits the events of each step and `workspace.changed`.
     */
    delete: base.input(WorkspaceDeleteInputSchema).output(WorkspaceDeletedSchema),
    /**
     * Moves a project into another normal workspace: the row only, the files stay and a running job runs on. `NOT_FOUND` for an
     * unknown project or workspace; `CONFLICT` (`reason: 'anonymous'`) into or out of the anonymous session. The same workspace
     * answers the project and sends nothing. When it was the last project of its workspace, that workspace gets an empty «Колекція»
     * (as `workspaces.add` names it). Emits `project.updated`.
     */
    moveProject: base.input(WorkspaceMoveProjectInputSchema).output(ProjectSchema),
  },
  anonymous: anonymousProcedures,
  threads: {
    ensure: base.input(ThreadEnsureInputSchema).output(ThreadSchema),
    get: base
      .input(byId(ThreadIdSchema))
      .output(z.object({ thread: ThreadSchema, turns: z.array(TurnSchema) })),
  },
  turns: {
    /**
     * Generation turns of a project (or one thread), newest first and cursor-paged, each with
     * its frames and jobs: what the gallery groups by request, in one call per page.
     */
    list: base.input(TurnsListInputSchema).output(TurnListPageSchema),
    /**
     * An agent's note in a thread (`onart post`): text, the frames it names and the turn it is
     * about (default: the author's newest generation turn in the thread). `NOT_FOUND` for an
     * unknown project or `about`; `INVALID_INPUT` for a frame or turn of another project.
     */
    post: base.input(TurnsPostInputSchema).output(TurnsPostResultSchema),
    /**
     * A contact sheet of a turn (`onart sheet`) or of chosen frames (`frameIds`, in the order given: the window's selection):
     * one PNG with the turn's active frames in request order, a near-square grid of equal cells with a thin gap and no
     * labels, composed in memory and answered as `{ png (base64), width, height, frames }`: the studio keeps no sheet, the
     * caller stores it. It is never a frame. `NOT_FOUND` for an unknown turn or frame, or a turn with no active frame;
     * `INVALID_INPUT` for a trashed frame; `CONFLICT` (`anonymous`) for the anonymous session's turn or frame.
     */
    sheet: base.input(TurnSheetInputSchema).output(TurnSheetSchema),
  },
  assets: {
    /** Copies an image file into the project's `.onart/refs/` (by sha256) and answers its asset. */
    import: base.input(AssetImportInputSchema).output(AssetSchema),
    /**
     * The same from bytes (multipart; the refs zone, a photo from the phone): sniffs PNG / JPEG / WebP, stores
     * the file once per project and answers its asset. A refused file is `INVALID_INPUT` with `details`
     * `{ reason: format | too-large | unreadable }`; a body over the server's limit is `too-large`.
     * `NOT_FOUND` for an unknown project, `CONFLICT` while the gallery moves. Open to a phone guest.
     */
    upload: base.input(AssetUploadInputSchema).output(AssetSchema),
  },
  generate: {
    submit: base.input(GenerationRequestSchema).output(SubmitResultSchema),
    /**
     * Adds frames to a queued request (`onart more`, MCP `jobs` `more`): `count` new frames on new random seeds, or `seeds` exactly
     * those (a seed of a cancelled or failed job comes back into its own turn). The new jobs are the turn's own, in its project,
     * thread and author, with its stored request (never changed) and only the seeds new; everything `generate.submit` refuses,
     * this refuses the same way, storing nothing. Answers like `generate.submit`: the turn's id and the new job ids only.
     * `NOT_FOUND` for no turn or a turn of the other side; `CONFLICT` with `details.reason` `not-generate`, `turn-ended`
     * (`count` of a turn with no live job) or `seed-taken` (`details.seeds`); `INVALID_INPUT` with `details.reason` `range`
     * when the turn's frames and the new ones pass `MAX_SEEDS_PER_REQUEST`.
     */
    more: base.input(MoreFramesInputSchema).output(SubmitResultSchema),
    /**
     * Read-only: the size a request would be generated at (`onart size`, the panel's «Розмір» preview) — the model's rule
     * for `size`, `aspect` (a ratio, or the first ref's / the init's own proportion), the profile and the limits,
     * plus the warnings a submit would carry. `NOT_FOUND` for an unknown model, mode, profile or image;
     * `INVALID_INPUT` for refs without a project.
     */
    size: base.input(FrameSizeInputSchema).output(FrameSizeSchema),
  },
  postprocess: {
    /**
     * Runs a procedure on a frame (`onart pp 2048 <frame>`): one `postprocess` turn with one job,
     * answered like `generate.submit`; the result is a child frame of `frameId`.
     */
    run: base.input(PostProcessRequestSchema).output(SubmitResultSchema),
  },
  jobs: {
    list: base.input(JobsListInputSchema).output(z.array(JobSchema)),
    get: base.input(byId(JobIdSchema)).output(JobSchema),
    /** Cancels one job, or every job of a turn. */
    cancel: base
      .input(z.union([byId(JobIdSchema), z.strictObject({ turnId: TurnIdSchema })]))
      .output(CancelResultSchema),
    /**
     * Ends a running frame early: the engine stops sampling at the end of the step in flight and the graph goes on through the
     * real VAE and the save, so the job stays `running` and ends `done` with a frame noted `stepsDone` of its steps. Never touches
     * the job's abort: a cancel is another act. `CONFLICT` with `details.reason` one of `SKIP_REFUSAL` (not running, not
     * sampling, no step done yet, the step in flight is the last); a second skip of a job is ok. `NOT_FOUND` for an unknown job
     * or one of the other side. Open to a phone guest, like `jobs.cancel`.
     */
    skip: base.input(byId(JobIdSchema)).output(SkipResultSchema),
  },
  queue: {
    status: base.output(QueueStatusSchema),
    /**
     * Puts the load out and holds the queue: the running job is interrupted (the way a cancel stops it) and goes back to the head
     * of the queue, waiting, its attempt not counted, with no error and no frame; no automatic load starts. Nothing is unloaded.
     * A helper call that runs stops and waits again with the others until `resume` (no caller fails); a model's load stops at its
     * next part (the part being read stays held, the rest read absent with cause `pause`); the helper's start is killed.
     */
    pause: base.output(QueueStatusSchema),
    /** Releases the queue: the interrupted job runs again with the same seed, then the rest in order. */
    resume: base.output(QueueStatusSchema),
    /**
     * «Очистити чергу»: cancels every job that has not started (`queued`, `waiting_gpu`) in one step;
     * the running one keeps going. Answers what the undo resubmits, generations and post-processing runs alike (`QueueClearResultSchema`). Empty when nothing
     * waited. Open to a phone guest, like `jobs.cancel`.
     */
    clear: base.output(QueueClearResultSchema),
  },
  frames: {
    get: base.input(byId(FrameIdSchema)).output(FrameSchema),
    list: base
      .input(FramesListInputSchema)
      .output(z.object({ items: z.array(FrameSchema), nextCursor: z.string().nullable() })),
    ...frameHistoryProcedures,
    /**
     * Makes an active version the main one of its card: the marks and the place of the old main (vote, «Обране»,
     * comment, position) pass to it, no journal row is written. Answers the main as it is now; already main changes nothing and
     * emits nothing. Emits `frame.mainChanged`. `NOT_FOUND` for an unknown frame, `INVALID_INPUT` for a frame that is not
     * active, `CONFLICT` (`details.reason: 'user-card'`) for an agent on a card whose main is the user's. Open to a phone guest.
     */
    setMain: base.input(FramesSetMainInputSchema).output(FrameSchema),
    /**
     * Brings the user's own pictures into a project: bytes as multipart, PNG / JPEG / WebP kept
     * as they came under the sanitized file name, one frame each (`origin: 'imported'`). The same bytes again
     * answer the existing active frame. A call that adds frames makes one `import` turn (`turn.created`, then
     * `frame.created` per frame); a refused file only shows in its item. `NOT_FOUND` for an unknown project or
     * thread; `CONFLICT` while the gallery moves. Open to a phone guest.
     */
    import: base.input(FramesImportInputSchema).output(FramesImportResultSchema),
    /** Puts a like or a dislike on frames, or clears the vote with `null` (journaled); `NOT_FOUND` for an unknown id, nothing changes then. */
    vote: base.input(FramesVoteInputSchema).output(FramesChangedSchema),
    /**
     * Puts frames in «Обране» or takes them out, apart from the vote; `NOT_FOUND` for an unknown id,
     * nothing changes then. Not journaled: it is no pick. Emits `frame.updated`.
     */
    favorite: base.input(FramesFavoriteInputSchema).output(FramesChangedSchema),
    /**
     * Moves frames and their sidecars into the gallery's shared `_trash/` (the anonymous session's own; nothing is
     * deleted), flat under a free name, and records `trashedFrom`; already trashed ones stay. `CONFLICT` while a queued or running job reads
     * a frame (`details` `FramesMoveRefused`, as `move`), or while a frame's earlier move waits to be put back (`reason: 'unsettled'`; `'unreadable'` when a drive of the move did not answer); nothing is trashed then. The main of a card takes every active
     * version of it into the trash (the answer lists the frames asked for); `versionOnly: true` trashes that frame
     * alone and, when it was the main, passes the main to its base if alive, else to the newest alive version.
     */
    trash: base.input(FramesTrashInputSchema).output(FramesChangedSchema),
    /**
     * Moves trashed frames back from the trash: to `trashedFrom` when it is free, else flat in the root under a free
     * name. With `projectId` they are restored straight into that project (its `main` thread, a free file name there)
     * instead of the one each came from. A frame whose project was deleted (`projectDeleted`) needs
     * `projectId`: without it the call is `CONFLICT` (`details` `FramesRestoreRefused`, nothing restored). Already
     * active frames stay. The main of a card brings back the rows trashed with it; a version comes back into its
     * card, or, when the card has no active main (it is in the trash), or with `projectId`, leaves it for a card of its own.
     */
    restore: base.input(FramesRestoreInputSchema).output(FramesChangedSchema),
    /**
     * Moves active frames into another project: the files go to the target's output root under a
     * free name (`_v2` on a clash), the sidecar is rewritten (project, thread, turn, paths) and the index row is
     * relocated; id, key, vote, comment and previews stay. Per source turn the target's `main` thread gets a twin turn
     * (same kind, request, author and time, no jobs; reused when one exists), so the grouped view keeps the request
     * heads. A trashed frame is `INVALID_INPUT` (nothing changes then), a frame already in the target is skipped,
     * `NOT_FOUND` for an unknown frame or project, `CONFLICT` while the gallery moves or a queued or running job reads
     * a frame (`details` `FramesMoveRefused`), or a frame's earlier move waits to be put back (`reason: 'unsettled'`). Emits `turn.created` per new twin turn, then one `frame.updated`.
     * A frame of a card moves with the whole card: its other active versions with their files, its trashed and
     * deleted rows by their rows alone; a frame of the anonymous session is kept alone and leaves its card.
     * Open to a phone guest like `trash`.
     */
    move: base.input(FramesMoveInputSchema).output(FramesChangedSchema),
    /**
     * Copies active frames in their own project: the picture goes beside the original (same folder and
     * extension) under `<name>_copy`, `_copy_v2`…, and the copy's record is the original's whole sidecar (prompt, seed, model,
     * refs, `turnId`, `author`…) with a new id, new files and `createdAt` now. The copy starts clean: no vote, star, comment
     * or collection, no versions (a version that is not its card's main becomes a card of its own). In the project's own order
     * it stands right after its original (a batch: each after its own; projects may be mixed), in time order as the newest.
     * Answers the copies in input order (a repeated id once). `NOT_FOUND` for an unknown id, `INVALID_INPUT` (`id`, `status`)
     * for a frame that is not active, `CONFLICT` (`details` `FramesDuplicateRefused`: `session`, `unreachable`, `unreadable`)
     * or `moving` while the gallery moves; nothing is copied then, and a failing file removes the copies already made.
     * Emits `frame.created` per copy, then `frames.reordered` per project. Open to a phone guest (ids only, no path).
     */
    duplicate: base.input(FramesIdsInputSchema).output(FramesChangedSchema),
    /**
     * Releases a version from its card: the active row becomes the main of a card of its own, an image apart, with no mark, and
     * stands right after its old card in the project's own order. Nothing is lost: the frame keeps its id, files, sidecar and
     * `parentId`; no file moves. When it is the main of its card, the card's marks and place pass first to its base if that is
     * an active row, else to the newest active row, so the card it leaves keeps its main. Answers the frame as it is now (one
     * item). `NOT_FOUND` for an unknown frame, `INVALID_INPUT` for a frame that is not active or has no other active row in its
     * card, `CONFLICT` (`details.reason: 'user-card'`) for an agent on a card that holds a row of the user's, or `moving` while
     * the gallery moves. Emits `frame.mainChanged` when the main passed, then `frame.updated` and `frames.reordered`. Open to a
     * phone guest.
     */
    detach: base.input(FramesDetachInputSchema).output(FramesChangedSchema),
    /**
     * Makes a new frame beside an active frame from a rectangle of its picture (scaled by `scale` first, its EXIF orientation applied).
     * A rectangle inside the picture is cut at once, never through the GPU queue, as is a scale at or below the picture's own pixels
     * (a resample), and answers `{ kind: 'frame' }`. A rectangle that reaches past the picture's edges, or a scale past its own pixels
     * with `redraw`, queues one job of the model that draws the margins or redraws the picture, and answers `{ kind: 'job' }`. The
     * child takes the source's generation parameters, `parentId` the source, the source's turn and thread; a card of its own, placed
     * right after the source in the project's order, with no marks. The source is never changed. Emits `frame.created`, then
     * `frames.reordered` (a job: when its frame is saved). `NOT_FOUND` for an unknown frame, `INVALID_INPUT` for a frame that is not
     * active, a rectangle with no pixel of the picture (`details.reason: 'outside'`), or a margin when no model can draw one
     * (`details.reason: 'no-area-mode'`) or a redraw when none takes a start image (`'no-redraw-mode'`), `CONFLICT` (`session`, as
     * `FramesDuplicateRefused`) for a frame of the anonymous session (judged first of all; an agent is answered `NOT_FOUND`), or
     * `moving` while the gallery moves; nothing is written then. Open to a phone guest (an id and a rectangle).
     */
    crop: base.input(FramesCropInputSchema).output(FramesCropResultSchema),
    /**
     * Puts frames of one project at the start or the end of its gallery, or before / after another frame of it: the user's own order, the default being the time order. The block keeps the order its frames have now.
     * `NOT_FOUND` for an unknown frame, `CONFLICT` (`details.reason: 'mixed-projects'`) when the frames, or the anchor, are
     * of several projects, `INVALID_INPUT` for a frame that is not active or an anchor inside the block. A frame
     * already there changes nothing. Emits `frames.reordered`. A new, imported or moved-in frame is first; a restored one keeps the place it had. A
     * reorder while a client pages a list can skip or repeat a frame. Open to a phone guest.
     */
    order: base.input(FramesOrderInputSchema).output(FramesChangedSchema),
    /**
     * Sets the order of a project's frames as a whole. `{ projectId, by: 'time' }` gives the project back
     * the time order, newest first, and answers `{ was }`: its frames, in the order they stood in before (empty when none moved).
     * `{ projectId, order }` (a `was`) puts those frames back: they take, in that order, the places the same frames hold now,
     * a frame added since stays where it is, and a named frame that is no longer an active card of the project (trashed or moved
     * since) is skipped, so the rest still go back in their order. `NOT_FOUND` for an unknown project, `INVALID_INPUT` for the time
     * order of a project over `MAX_ARRANGED_FRAMES` (nothing is written). Emits `frames.reordered` when something changed. Open to a phone guest.
     */
    arrange: base.input(FramesArrangeInputSchema).output(FramesArrangedSchema),
    /**
     * Deletes trashed frames for good (`ids`, or `{ all: true, workspaceId }` for the whole trash of a workspace): the PNG, the sidecar and the
     * cached previews go, the row stays as `purged`. Only trashed frames, unless `active`: an active one is `INVALID_INPUT`
     * (nothing changes then), an unknown id `NOT_FOUND`, an already purged one is skipped. Cannot be undone.
     * Emits `frame.updated` with the purged ids. PC-only, except the active anonymous session's own frames.
     * The main of a trashed card takes the rows trashed with it, a version only itself (its row stays as the
     * history's stub); a session card's main takes the whole card, and `versionOnly: true` deletes one version and passes the main on.
     * With `active: true` (the user's window, Shift) the active frames named are trashed first, with every refusal of
     * `frames.trash` (`in-use` stays put), then purged: one call, so a failure after the trash leaves the frame in the trash.
     * A frame whose files lie on a drive that is not there, or whose earlier move still waits to be put back, is not deleted: named
     * `ids` are refused whole (`CONFLICT`, `reason: 'unreachable'`, `ids` of those frames, nothing deleted); `all` leaves them in the
     * trash and names them as `unreachable` in the answer. A frame whose move waits on a drive that is there is the same with `unsettled`, one whose
     * drive did not answer (access denied, a disk error) with `unreadable`.
     * `forget: true` is the way out for a drive gone for good: it ends the named frames' rows (active ones too) and their previews,
     * and leaves their files where they are, so it takes only frames whose drive is not there (`unreadable`, `unsettled` or `reachable` refuse it whole).
     */
    purge: base.input(FramesPurgeInputSchema).output(FramesPurgedSchema),
    /** Opens Explorer with the frame's file selected (the path is read from the frame's row) and returns it. */
    reveal: base.input(byId(FrameIdSchema)).output(z.object({ path: PathPairSchema })),
    /**
     * The file an OS drag of the frame hands out, for the shell alone: a frame of a project is its own
     * file; a frame of the anonymous session is written plain, named as it would be kept, under the session's `drag` folder,
     * where it stays until the session ends. PC-only and the user's: no `onart` command, MCP action or skill names it.
     * `NOT_FOUND` for an unknown frame or a container gone from disk.
     */
    dragFile: base.input(byId(FrameIdSchema)).output(z.object({ path: PathPairSchema })),
    /**
     * Sets, changes or deletes (`null` or an empty text) the user's comment on a frame and
     * answers the frame. The same text again changes nothing and writes no journal entry.
     * Emits `frame.updated` and `pick.changed`.
     */
    comment: base.input(FramesCommentInputSchema).output(FrameSchema),
  },
  picks: {
    /**
     * The pick journal of a project or one thread after `sinceSeq` (oldest first, paged by
     * `limit`), each entry with its frame as it is now, plus the frames liked, disliked or commented
     * right now. `NOT_FOUND` for an unknown project or thread.
     */
    list: base.input(PicksListInputSchema).output(PicksListResultSchema),
  },
  loras: lorasProcedures,
  models: modelsProcedures,
  prompt: {
    /**
     * The prompt helper: writes a new prompt from a brief (blank `positive`) or edits
     * the given one by an instruction, and writes or edits the negative only when `negative` is
     * sent, through the configured OpenAI-compatible LLM; nothing is stored or applied. `LLM_UNAVAILABLE` when the
     * server does not answer, `LLM_BAD_OUTPUT` when its answer cannot be read.
     */
    correct: base.input(PromptCorrectInputSchema).output(PromptCorrectionSchema),
    /**
     * Image to prompt: the configured vision model reads the frame's picture (a JPEG of at most
     * 1024 px on its long side) and writes the prompt that would make it, in the helper's form, plus a
     * one-line note; nothing is stored or applied. `NOT_FOUND` for an unknown frame or a PNG gone from disk,
     * `LLM_UNAVAILABLE` when the server does not answer, `LLM_NO_VISION` when it refuses the picture (llama-server
     * started without `--mmproj`), `LLM_BAD_OUTPUT` when its answer cannot be read.
     */
    describe: base.input(PromptDescribeInputSchema).output(PromptDescriptionSchema),
    /**
     * Detail areas to prompts: the configured vision model describes each detail area of the mask from that area's crop alone (one
     * call a crop, all in one queue task), in mode `detail`, and answers one entry per area with its own bounds; nothing is stored
     * or applied, and the caller sends the entries back as `detail.areas`. `NOT_FOUND` for an unknown frame or mask,
     * `INVALID_INPUT` (`detail-empty`) when the mask holds no detail area, `LLM_UNAVAILABLE`, `LLM_NO_VISION`, `LLM_BAD_OUTPUT`
     * as for `prompt.describe`.
     */
    detail: base.input(PromptDetailInputSchema).output(PromptDetailSchema),
  },
  collections: collectionsProcedures,
  storage: storageProcedures,
  transfer: transferProcedures,
  report: reportProcedures,
  cloud: cloudProcedures,
  update: updateProcedures,
  board: boardProcedures,
  draft: draftProcedures,
  ui: uiProcedures,
  https: httpsProcedures,
  looks: looksProcedures,
  llm: llmProcedures,
  helpers: helpersProcedures,
  memory: {
    /**
     * The model memory at a glance: every chosen part with its real place and state, the GPU and RAM figures,
     * the GPU lane, the switches and the last transitions. `models` narrows the parts to those models. `peek` lists the parts of every installed model
     * (or of the named ones) without choosing them. Any host.
     */
    status: base.input(MemoryStatusInputSchema).output(ModelMemorySchema),
    /**
     * Loads parts into VRAM (or RAM with `to: ram`) through the GPU lane: the targets' parts not held. It
     * answers with what started and what was refused (`NO_ROOM` with the room, `IN_USE`, `MODEL_FILES`, `NO_ENGINE`);
     * `memory.changed` events follow. While a job, a helper call or another act holds the lane it answers `started` with every
     * key at once: `started` then means taken, not begun. The act waits for its turn after the running job, the parts
     * read `waiting`, and a refusal at the turn (`NO_ROOM`) lands on the part's row (`room`), not on this call. A held part a job
     * uses takes its placement now and moves after the job. `memory.cancel` takes the act off and is no error. Any host.
     */
    load: base.input(MemoryLoadInputSchema).output(MemoryActResultSchema),
    /**
     * Unloads parts: out of memory, or to RAM with `to: ram`. A part in use is refused `IN_USE` at once; a part
     * queued jobs need is allowed, those jobs go `waiting_model`. `targets: 'all'` unloads every engine part and the LLM and leaves the engine process running.
     * While the lane is held the other parts answer `started` at once and leave after the running job, as for a load.
     * Any host.
     */
    unload: base.input(MemoryUnloadInputSchema).output(MemoryActResultSchema),
    /**
     * Stops one part's queued or running load; `cancelled: false` when nothing of that part was loading. A placement
     * a part in use took from the load stays, and the part goes there after the job. Any host.
     */
    cancel: base.input(MemoryCancelInputSchema).output(MemoryCancelResultSchema),
  },
  settings: {
    /**
     * The settings the SPA edits, plus the folders in force (`pathsInForce`); secrets are
     * never returned (the LLM key shows as `apiKeySet`).
     */
    get: base.output(SettingsGetResultSchema),
    /**
     * The gallery, models and engine folders at rest: each one's path, the bytes under it and the free room on its drive. The
     * free room is read at the call; the bytes come from a background weighing kept until the folder changes, so a call never
     * waits for a scan (`null` until the first one ends; `settings.changed` follows its end). Changes nothing.
     */
    folders: base.output(FoldersStatusSchema),
    /**
     * The texts of one prompt profile in force now (each assistant mode's middle and each area kind's ready text, with where it comes
     * from: the studio's shipped text or a departure of the profile), its picture switches, its area kinds' routes and who uses it.
     * The SPA cannot read the shipped text from core, so this is where it comes from. With `profile` that profile; else the profile
     * `workspace` (a workspace's id or `anonymous`) uses; with neither, `standard`. Any host; the change is `settings.set` (`prompts`).
     */
    prompts: base.input(PromptTextsInputSchema.optional()).output(PromptTextsSchema),
    /**
     * Changes the given keys, validates the whole config, writes `config.json` atomically (one
     * write at a time, keys not named are kept) and answers the new settings, which are in force already (a new `network.port`
     * and `paths.engine` included); emits `settings.changed`. `CONFLICT` (`details { key, reason: 'busy' }`) for a `network.port`
     * another program holds and for a `paths.engine` change while a job runs or waits; nothing is written then.
     * `INVALID_INPUT` for a bad value or a folder the studio must not use (C:, a model folder...);
     * a refused folder has `details` of `PathRefusalDetailsSchema` (`key` `paths.<name>`, `reason`, `what`), a refused engine flag
     * `EngineFlagRefusalDetailsSchema` (`key` `engine.flags`, `reason`, `flag`).
     */
    set: base.input(SettingsSetInputSchema).output(SettingsSetResultSchema),
    /** Asks the assistant's server in use, or the connected one named, for `/models`; a dead server is `ok: false`, not an error. */
    testLlm: base.input(LLM_TEST_SHAPES.input).output(LLM_TEST_SHAPES.output),
    /**
     * Opens a folder of this PC in Explorer, on the user's screen: the «open» of every path row (the gallery, models and engine
     * folders, a project's and a workspace's). `NOT_FOUND` when the path is not an existing folder (nothing is created). PC-only.
     */
    openFolder: base.input(OpenFolderInputSchema).output(OpenedSchema),
  },
  agent: {
    /**
     * Where the MCP server the studio supervises stands: the switch (`agent.mcp.enabled`), the state
     * (`off` | `starting` | `listening` | `failed` with `reason`) and the address. `onart mcp` over stdio asks it at start and
     * refuses while `enabled` is false: one switch governs both doors. Any host; `agent.mcp` events follow changes.
     */
    status: base.output(AgentStatusSchema),
    /**
     * The agents' call log, newest first (`before` = the last `seq` of the previous page): one row per agent call with
     * its channel (`mcp` | `cli`), author, action, procedure count, outcome, duration and turn; never prompt text. Any host.
     */
    calls: base.input(AgentCallsInputSchema).output(AgentCallsResultSchema),
    /**
     * «Спробувати знову» after the MCP server failed: the studio forgets the sticky failure of the port in force
     * and starts the server afresh, and answers the status once it listens or has failed again. Only a `failed` server is
     * touched: one that is off, starting or listening is left as it is. PC-only: it starts a process.
     */
    retry: base.output(AgentStatusSchema),
    /**
     * A command's own failure for the call log: `onart` and `onart mcp` send it, with the same `x-onart-call` header as
     * the call's other requests, when a command failed on the client's side after the studio answered `ok` to everything it
     * asked (a job that failed under `--wait`, an answer outside the contract). The row of that call, if it exists and still reads
     * `ok`, takes the code; `recorded` says whether it did. It is no procedure of the call: it adds nothing to the count and is never
     * logged itself. PC-only (the agents run on the PC).
     */
    report: base.input(AgentReportInputSchema).output(AgentReportResultSchema),
    /** The text of the `onart` skill (`apps/cli/skill/onart/SKILL.md`) to copy or save; `NOT_FOUND` when this build carries none. Any host. */
    skill: base.output(AgentSkillSchema),
  },
  profiles: {
    /** The user's saved profiles, oldest first; only the ones of `model` when given. */
    list: base.input(ProfilesListInputSchema).output(z.array(SavedProfileSchema)),
    /** Saves a new profile for a model; `CONFLICT` when the model already has that name, `INVALID_INPUT` with `details { key: 'profiles', model, field, reason: 'range' }` (`ProfileRangeRefusal`) for a value outside the model's range. */
    save: base.input(ProfileSaveInputSchema).output(SavedProfileSchema),
    /** Renames a profile; `CONFLICT` on a name the model has, `NOT_FOUND` for an unknown id. */
    rename: base.input(ProfileRenameInputSchema).output(SavedProfileSchema),
    /** Writes new panel values into an existing profile, keeping its name; `NOT_FOUND` for an unknown id, `INVALID_INPUT` (`ProfileRangeRefusal`) for a value outside the model's range. */
    update: base.input(ProfileUpdateInputSchema).output(SavedProfileSchema),
    delete: base.input(byId(ProfileIdSchema)).output(byId(ProfileIdSchema)),
  },
  presets: {
    /** The chips of one kind in their order: the project's own first when `projectId` is given, then the global ones (the seven built-in negatives are global). */
    list: base.input(PresetsListInputSchema).output(z.array(PresetSchema)),
    /** Saves a text with an automatic name; the same text twice is not added (`duplicate: true`). */
    save: base.input(PresetSaveInputSchema).output(PresetSaveResultSchema),
    rename: base.input(PresetRenameInputSchema).output(PresetSchema),
    /**
     * Writes a new text into a saved text, keeping its name; answers the updated preset.
     * `NOT_FOUND` for an unknown id; `CONFLICT` with `details { reason: 'duplicate', id }` when another
     * preset of the kind already holds that text (ignoring letter case and runs of whitespace).
     */
    update: base.input(PresetUpdateInputSchema).output(PresetSchema),
    delete: base.input(byId(PresetIdSchema)).output(byId(PresetIdSchema)),
    /** Puts `ids` first in this order; answers the whole list of the kind. */
    reorder: base.input(PresetReorderInputSchema).output(z.array(PresetSchema)),
    /** Writes the seven built-in negatives back as shipped: a deleted one is made again at its place, a changed one is reset (name and text). Answers the ids written. */
    restoreBuiltin: base.output(PresetRestoreResultSchema),
  },
  /** The event stream; the server resumes from the client's `Last-Event-ID`. */
  events: base.output(eventIterator(StudioEventSchema)),
};

/** The type of the oRPC contract, for typed clients and the server's implementer. */
export type ApiContract = typeof apiContract;
