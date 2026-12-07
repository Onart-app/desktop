import {
  anonymousWorkspaceIds,
  conflictRefusal,
  makeCancelJobs,
  makeClearQueue,
  makeEngineOfJob,
  makeEnsureThread,
  makeGetFrame,
  makeGetJob,
  makeGetThread,
  makeImportLock,
  makeListAgentCalls,
  makeListAreaPictures,
  makeListFrames,
  makeListVersions,
  makeListJobs,
  makeListPicks,
  makeListTurns,
  makeReportAgentCall,
  makePostTurn,
  makeSkipJob,
  makeFollowRefs,
  makeStartEngines,
  makeStreamEvents,
} from '@onart/core';
import { DOOR_REFUSAL, pathPairFromWindows, STUDIO_AT_WORK } from '@onart/contracts';
import { randomIds, systemClock } from '@onart/infra';

import { dataKeyOf } from './data-key.ts';
import { makeDataFolderCheck } from './data-folder-check.ts';
import { makeSwitchDataFolder } from './data-folder-switch.ts';
import { workReason } from './environment.ts';
import { chainDownloads } from './model-download-queue.ts';
import { buildOpenFolder } from './open-folder.ts';
import { makeReadAgentSkill, withAgentPaths } from './agent-skill.ts';
import {
  buildFrameActions,
  buildImports,
  buildDragFile,
  buildReveal,
  buildTurnSheet,
  buildProjects,
  buildShutdown,
  buildWorkspaces,
} from './build-router-gallery.ts';
import { guardedFramesOf, whileSessionFills } from './frame-guard.ts';
import { freshReport } from './hardware.ts';
import { callerIn } from './http/remote-guard.ts';
import { reportedCallOf } from './http/agent-log.ts';
import { buildBoard } from './board.ts';
import { buildCollections } from './collections.ts';
import { buildSubmits } from './build-router-submits.ts';
import { buildCropFrames } from './build-crop.ts';
import { buildDraft } from './draft.ts';
import { buildUi } from './ui-door.ts';
import { buildLibrary } from './library.ts';
import { buildDescribe, buildDetail, buildPrompts, maskReader, pictureSource } from './llm.ts';
import { buildListModels, searchModels } from './models-list.ts';
import { checkConnection } from './cloud-check.ts';
import { remoteKeyOf } from './settings-cloud.ts';
import { promptSeesOfProject, promptSetOfProject } from './settings-prompts.ts';
import { buildStatus } from './status-sources.ts';

import type { LeasedCall } from './llm.ts';
import type { RouterContext } from './router-context.ts';
import type { BuiltRouterDeps, RouterDeps } from './rpc/router.ts';
import type { Health, ModelId } from '@onart/contracts';
import type { FollowRefs, SkipJob, UploadAsset } from '@onart/core';

/**
 * `settings.dataFolderCheck`: the judge over the live config and the engine home the studio started with; refused while the
 * anonymous session lives.
 */
const buildDataFolderCheck = ({
  settings,
  layout,
  stores,
}: Pick<RouterContext, 'settings' | 'layout' | 'stores'>) =>
  makeDataFolderCheck({
    config: settings.config,
    engineHome: () => settings.pathsInForce().engine,
    layout,
    sessionLive: () => anonymousWorkspaceIds(stores.workspaces.list()).size > 0,
  });

/**
 * `system.switchDataFolder`: the judge again, then a refusal while a job, a helper call, an install or a download is under way, then
 * the switch `createApp` holds.
 */
const buildSwitchDataFolder = (
  context: Pick<
    RouterContext,
    | 'settings'
    | 'layout'
    | 'stores'
    | 'setup'
    | 'scheduler'
    | 'modelFiles'
    | 'loraHub'
    | 'llmHub'
    | 'helperHub'
    | 'switchDataFolder'
  >,
) =>
  makeSwitchDataFolder({
    check: buildDataFolderCheck(context),
    workReason: () =>
      workReason(context.setup, context.scheduler) ??
      (chainDownloads(context).length > 0 ? STUDIO_AT_WORK : undefined),
    switchTo: context.switchDataFolder,
  });

/** The two ways the studio leaves the folder it stands on: `system.shutdown` and `system.switchDataFolder`. */
const buildStops = (
  context: Parameters<typeof buildShutdown>[0] & Parameters<typeof buildSwitchDataFolder>[0],
): Pick<RouterDeps, 'shutdown' | 'switchDataFolder'> => ({
  shutdown: buildShutdown(context),
  switchDataFolder: buildSwitchDataFolder(context),
});

/** A picture of another project follows the user into the project it is used in as an asset, through the user's own upload. */
const buildFollowRefs = (
  { stores }: Pick<RouterContext, 'stores'>,
  uploadAsset: UploadAsset,
): FollowRefs =>
  makeFollowRefs({
    frames: stores.frames,
    assets: stores.assets,
    projects: stores.projects,
    session: stores.sessionPictures,
    frameBytes: stores.frameBytes,
    uploadAsset,
  });

/**
 * The local LLM's procedures: `prompt.correct`, `prompt.describe` and `prompt.detail` run as tasks of the scheduler's
 * GPU lane, inside which the runtime makes the studio's llama-server ready; `llm.cancel` takes a task off the lane; the
 * hub and the server procedures are wired in `model-services.ts` and `llm-runtime.ts`.
 */
const buildLlmRoutes = ({
  settings,
  stores,
  scheduler,
  llm,
  llmHub,
  folderMove,
  loras,
  adapters,
  onLorasBlock,
  modelMemory,
  scope,
  spend,
  updating,
}: Pick<
  RouterContext,
  | 'settings'
  | 'stores'
  | 'scheduler'
  | 'llm'
  | 'llmHub'
  | 'folderMove'
  | 'loras'
  | 'adapters'
  | 'onLorasBlock'
  | 'modelMemory'
  | 'scope'
  | 'spend'
  | 'updating'
>): Pick<
  RouterDeps,
  | 'correctPrompt'
  | 'describePrompt'
  | 'detailPrompts'
  | 'listLlmModels'
  | 'cancelLlmTask'
  | 'llmHub'
  | 'llmServer'
> => {
  const shared = {
    ids: randomIds,
    runtime: llm.runtime,
    briefs: loras.briefs,
    texts: promptSetOfProject(settings.config, stores),
    manifests: (model: ModelId) => adapters.get(model)?.manifest,
    onBlock: onLorasBlock,
    picture: pictureSource(stores),
    assistantSpend: spend.assistant,
  };
  const getFrame = makeGetFrame({ frames: stores.frames });
  const prompts = buildPrompts({
    ...shared,
    settings: settings.llm,
    sees: promptSeesOfProject(settings.config, stores),
  });
  const describe = buildDescribe({ ...shared, getFrame });
  const detail = buildDetail({ ...shared, getFrame, readMask: maskReader(stores) });
  return {
    ...prompts,
    correctPrompt: whileUpdating(updating, prompts.correctPrompt),
    describePrompt: whileUpdating(updating, describe.describePrompt),
    detailPrompts: whileUpdating(updating, detail.detailPrompts),
    cancelLlmTask: (input, asAgent) => ({
      // a session's call answers an agent as an unknown one: the user's helper call is not an agent's to cancel
      cancelled:
        !(
          asAgent &&
          scope.hiddenTask(scheduler.status().llm.find((task) => task.id === input.id) ?? {})
        ) && scheduler.cancelLease(input.id),
    }),
    llmHub: {
      ...llmHub,
      download: (input) => whileModelsStay(folderMove, () => llmHub.download(input)),
    },
    llmServer: { ...llm.routes, restartHelper: modelMemory.restartHelper },
  };
};

/** A helper call behind the update's door: it queues GPU work, so none is taken while the act copies and stops (`CONFLICT` `updating`). */
const whileUpdating =
  <Input, Output>(
    gate: RouterContext['updating'],
    call: LeasedCall<Input, Output>,
  ): LeasedCall<Input, Output> =>
  (input, signal, author) =>
    gate.guard(() => call(input, signal, author));

/** `agent.status | retry | calls | skill`: the MCP supervisor's state, the call log's pages and the skill file. */
const buildAgentSection = ({
  mcp,
  stores,
  layout,
  bus,
}: Pick<RouterContext, 'mcp' | 'stores' | 'layout' | 'bus'>): RouterDeps['agentSection'] => {
  const reportCall = makeReportAgentCall({
    calls: stores.agentCalls,
    onNews: (call) => {
      bus.publish({ type: 'agent.call', data: call });
    },
  });
  return {
    status: () => withAgentPaths(mcp.supervisor.status(), layout, mcp.command.state()),
    retry: async () => withAgentPaths(await mcp.supervisor.retry(), layout, mcp.command.state()),
    report: (context, { outcome }) => {
      const call = reportedCallOf(callerIn(context));
      return { recorded: call !== undefined && reportCall({ ...call, outcome }) };
    },
    calls: makeListAgentCalls({ calls: stores.agentCalls }),
    skill: makeReadAgentSkill(layout),
  };
};

/**
 * A download writes into the models folder, so none starts while that folder moves (`CONFLICT` `moving`, as the gallery's
 * writers are refused during its move); the move itself is refused while one runs.
 */
const whileModelsStay = <T>(
  move: RouterContext['folderMove'],
  work: () => Promise<T>,
): Promise<T> => Promise.try(() => move.guard('models', work));

/** The model side: `models.list` (what can run now), the file listing and downloads, the «Дифузія» catalog and the LoRA hub. */
const buildModelRoutes = (
  context: RouterContext,
): Pick<
  RouterDeps,
  | 'listModels'
  | 'modelFiles'
  | 'diffusionHub'
  | 'endedDownloads'
  | 'loraHub'
  | 'helperHub'
  | 'deletion'
  | 'revealFile'
> => ({
  listModels: buildListModels({
    adapters: context.adapters,
    presence: (manifest) => context.modelFiles.presence(manifest),
    chosenVariants: context.chosenVariants,
    decoderFacts: context.decoderFacts,
    remoteKeySet: (provider) => remoteKeyOf(context.settings.config(), provider) !== undefined,
    priceOf: context.spend.book.peek,
    warmPrices: (provider) => {
      void context.spend.book.ensure(provider); // never rejects; the book's stop ends it
    },
    latestUserModel: () =>
      context.stores.jobs.list({ author: 'user', kind: 'generate', limit: 1, normalOnly: true })[0]
        ?.model,
  }),
  modelFiles: {
    ...context.modelFiles,
    download: (input) =>
      whileModelsStay(context.folderMove, () => context.modelFiles.download(input)),
  },
  diffusionHub: context.diffusionHub,
  endedDownloads: context.endedDownloads,
  loraHub: {
    ...context.loraHub,
    download: (input) => whileModelsStay(context.folderMove, () => context.loraHub.download(input)),
  },
  helperHub: {
    ...context.helperHub,
    download: (input) =>
      whileModelsStay(context.folderMove, () => context.helperHub.download(input)),
  },
  deletion: context.deletion,
  revealFile: async (input) => {
    const path = await context.deletion.models.pathOf(input);
    await context.revealer.reveal(path);
    return { path: pathPairFromWindows(path) };
  },
});

/** `frames.areas`: over the store a development layout wires; an installed studio keeps none and refuses `dev-only`. */
const buildListAreaPictures = ({ stores }: RouterContext) =>
  stores.areaPictures === undefined
    ? () =>
        Promise.reject(
          conflictRefusal(
            DOOR_REFUSAL.devOnly,
            'Only a development build keeps the pictures of the area passes',
          ),
        )
    : makeListAreaPictures({ frames: stores.frames, store: stores.areaPictures });

/** `frames.get`, `frames.list`, `frames.versions`, `frames.areas` and the user's collections, which list and keep frames beside them. */
const buildFrameReads = (context: RouterContext) => {
  const { stores, bus, adapters } = context;
  return {
    getFrame: makeGetFrame({ frames: stores.frames }),
    listFrames: makeListFrames({ frames: stores.frames, models: searchModels(adapters) }),
    listVersions: makeListVersions({ frames: stores.frames }),
    listAreaPictures: buildListAreaPictures(context),
    ...buildCollections({ ...stores, bus }),
  };
};

/** `system.health`: the studio answers that it is up, with its version, build and process id. */
const buildHealth =
  (layout: RouterContext['layout'], config: RouterContext['config']) => (): Health => ({
    ok: true,
    version: layout.version,
    build: layout.build,
    dataKey: dataKeyOf(config.dataDir),
    pid: process.pid,
  });

/** `jobs.skip` over the running job's engine, found through its model's adapter. */
const buildSkipJob = ({ stores, adapters, setup }: RouterContext): SkipJob =>
  makeSkipJob({
    jobs: stores.jobs,
    engineOf: makeEngineOfJob({ jobs: stores.jobs, adapters, engines: setup.registry }),
  });

/**
 * A picture's entry into a project (`assets.upload`, `frames.import`): inside the gallery-move guard, and one into the anonymous session
 * also behind the update's door, since the stop would end what it adds (`CONFLICT` `updating`), as a submit does.
 */
const behindDoors =
  <Input extends { readonly projectId: string }, Output>(
    { galleryMove, scope, updating }: Pick<RouterContext, 'galleryMove' | 'scope' | 'updating'>,
    call: (input: Input) => Promise<Output>,
  ) =>
  (input: Input): Promise<Output> =>
    galleryMove.guard(() =>
      whileSessionFills({ updating }, scope.hidden(input.projectId), () => call(input)),
    );

/** Every use case the router calls but `https.status` and the `storage` group (see `BuiltRouterDeps`), wired over the stores, the bus, the engines and the executor. */
export const buildRouter = (context: RouterContext): BuiltRouterDeps => {
  const { layout, stores, bus, adapters, scheduler, loras, galleryMove, settings, stopping } =
    context;
  const clock = systemClock;
  const ids = randomIds;
  const { projects, threads, turns, turnFeed, jobs, frames, pickJournal } = stores;
  const ensureThread = makeEnsureThread({ threads, projects, ids, clock, bus });
  // One lock for every import of the studio: dedupe by bytes is exact, and `projects.delete` takes it
  // (`importLock.run`) around the close of a project, so it is never closed under an import. `assets.import` and
  // `assets.upload` run under it too: both look the project up first, so after the close they answer `NOT_FOUND`
  // and none can write a reference file after the purge.
  const importLock = makeImportLock();
  const rawFrameActions = buildFrameActions(context, { ensureThread, importLock });
  const { importAsset, uploadAsset, importFrames } = buildImports(
    context,
    ensureThread,
    importLock,
  );
  const guardedUpload: UploadAsset = behindDoors(context, (input) =>
    importLock.run(input.projectId, () => uploadAsset(input)),
  );
  const guardedFrames = guardedFramesOf(context, rawFrameActions);
  const projectRoutes = buildProjects(context, importLock, rawFrameActions);
  const followRefs = buildFollowRefs(context, guardedUpload);
  const submits = buildSubmits(context, followRefs, rawFrameActions.setMainFrame);
  return {
    health: buildHealth(layout, context.config),
    getSystemStatus: buildStatus(context),
    readHardware: freshReport(context.gpu, context.hardware),
    ...buildStops(context),
    memory: context.modelMemory,
    stopEngines: scheduler.stopEngines,
    startEngines: makeStartEngines({ registry: context.setup.registry, scheduler }),
    environment: context.environment,
    galleryMove,
    folderMove: context.folderMove,
    ...projectRoutes,
    ...buildWorkspaces(context, projectRoutes, importLock, rawFrameActions),
    scope: context.scope,
    ensureThread,
    getThread: makeGetThread({ threads, turns }),
    listTurns: makeListTurns({ feed: turnFeed, projects }),
    turnSheet: buildTurnSheet(context),
    postTurn: makePostTurn({ threads, turns, frames, projects, ensureThread, ids, clock, bus }),
    listPicks: makeListPicks({ frames, journal: pickJournal, projects, threads }),
    importAsset: (input) =>
      galleryMove.guard(() => importLock.run(input.projectId, () => importAsset(input))),
    uploadAsset: guardedUpload,
    importFrames: behindDoors(context, importFrames),
    ...submits,
    getJob: makeGetJob({ jobs }),
    cancelJobs: makeCancelJobs({ jobs, scheduler }),
    skipJob: buildSkipJob(context),
    getQueueStatus: scheduler.status,
    clearQueue: makeClearQueue({ jobs, turns, scheduler }),
    pauseQueue: scheduler.pause,
    resumeQueue: () => galleryMove.guard(scheduler.resume),
    listJobs: makeListJobs({ jobs }),
    ...buildFrameReads(context),
    ...buildDraft({ meta: stores.meta, workspaces: stores.workspaces, adapters, bus }),
    ...buildUi({ bus, dataDir: context.config.dataDir }),
    ...buildModelRoutes(context),
    revealFrame: buildReveal(context),
    dragFile: buildDragFile(context),
    ...guardedFrames,
    cropFrame: buildCropFrames(context, guardedFrames, submits.submitGeneration),
    ...buildBoard({ ...stores, bus }, guardedFrames.moveFrames),
    ...loras.routes,
    ...buildLibrary({ stores, bus, adapters }),
    settings,
    serviceKeyCheck: context.setup.keyCheck,
    cloudSpend: context.spend.month,
    cloudCheck: (input, signal) =>
      checkConnection(context.settings.config(), input, signal ?? new AbortController().signal),
    folders: context.folders,
    dataFolderCheck: buildDataFolderCheck(context),
    openSettingsFolder: buildOpenFolder(context),
    ...buildLlmRoutes(context),
    agentSection: buildAgentSection(context),
    streamEvents: makeStreamEvents({ bus, clock }),
    stopping,
  };
};
