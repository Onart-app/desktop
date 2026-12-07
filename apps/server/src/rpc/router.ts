import { apiContract } from '@onart/contracts';
import { parseLastEventId } from '@onart/core';
import { implement, withEventMeta } from '@orpc/server';

import {
  authored,
  callerIn,
  isLead,
  llmAuthorOf,
  seesNormalOnly,
  sideIn,
} from '../http/remote-guard.ts';
import { agentRouter } from './agent-router.ts';
import { agentSectionRouter } from './agent-section-router.ts';
import { httpsRouter } from './https-router.ts';
import { settingsFor } from './settings-router.ts';
import { helpersRouter } from './helpers-router.ts';
import { frameRouter } from './frames-router.ts';
import { generateRouter } from './generate-router.ts';
import { boardRouter } from './board-router.ts';
import { collectionsRouter } from './collections-router.ts';
import { storageRouter } from './storage-router.ts';
import { transferRouter } from './transfer-router.ts';
import { updateRouter } from './update-router.ts';
import { draftRouter } from './draft-router.ts';
import { uiRouter } from './ui-router.ts';
import { libraryRouter } from './library-router.ts';
import { llmRouter } from './llm-router.ts';
import { ifNotLoadedOf, memoryRouter } from './memory-router.ts';
import { modelsRouter } from './models-router.ts';
import { projectsRouter } from './projects-router.ts';
import { queueRouter } from './queue-router.ts';
import { cloudRouter } from './cloud-router.ts';
import { settingsRouter } from './settings-router.ts';
import { systemRouter } from './system-router.ts';
import { workspacesRouter } from './workspaces-router.ts';
import { modelServicesRouter } from './model-services-router.ts';

import type {
  ApiContract,
  EngineKind,
  Health,
  PromptCorrection,
  PromptCorrectInput,
  PromptDescribeInput,
  PromptDescription,
  PromptDetail,
  PromptDetailInput,
  ShutdownInput,
  ShutdownResult,
  StudioEvent,
  SwitchDataFolderInput,
  SwitchDataFolderResult,
} from '@onart/contracts';
import type { Context, Router } from '@orpc/server';
import type { BoardRoutes } from '../board.ts';
import type { CollectionRoutes } from '../collections.ts';
import type { DraftRoutes } from '../draft.ts';
import type { UiRoutes } from '../ui-door.ts';
import type { LibraryRoutes } from '../library.ts';
import type { LeasedCall } from '../llm.ts';
import type { MemoryRoutes } from '../memory-side.ts';
import type { LoraHubRoutes } from '../lora-hub.ts';
import type { AgentRoutes } from './agent-router.ts';
import type { AgentSectionRoutes } from './agent-section-router.ts';
import type { HttpsRoutes } from '../https-status.ts';
import type { FrameRoutes } from './frames-router.ts';
import type { GenerateRoutes } from './generate-router.ts';
import type { HelpersRoutes } from './helpers-router.ts';
import type { LlmRoutes } from './llm-router.ts';
import type { AnonymousScope } from '../anonymous-scope.ts';
import type { ModelsRoutes } from './models-router.ts';
import type { ProjectRoutes } from './projects-router.ts';
import type { QueueRoutes } from './queue-router.ts';
import type { SettingsRoutes } from './settings-router.ts';
import type { ModelServicesRoutes } from './model-services-router.ts';
import type { StorageRoutes } from './storage-router.ts';
import type { TransferRoutes } from '../transfer.ts';
import type { UpdateRoutes } from './update-router.ts';
import type { CloudRoutes } from './cloud-router.ts';
import type { LooksRoutes, WorkspaceRoutes } from './workspaces-router.ts';
import type {
  EnsureThread,
  GetSystemStatus,
  GetThread,
  ListLoras,
  LoraRecommended,
  OpenLoraFolder,
  ReadHardware,
  SetLoraTriggerWords,
  StreamEvents,
  SubmitPostProcess,
} from '@onart/core';

/** The use cases the router calls; `createApp` wires them. */
export interface RouterDeps
  extends
    AgentRoutes,
    AgentSectionRoutes,
    HttpsRoutes,
    FrameRoutes,
    GenerateRoutes,
    HelpersRoutes,
    BoardRoutes,
    CollectionRoutes,
    DraftRoutes,
    UiRoutes,
    LibraryRoutes,
    LlmRoutes,
    ModelsRoutes,
    ProjectRoutes,
    QueueRoutes,
    SettingsRoutes,
    ModelServicesRoutes,
    StorageRoutes,
    TransferRoutes,
    UpdateRoutes,
    CloudRoutes,
    LooksRoutes,
    WorkspaceRoutes {
  health: () => Health;
  getSystemStatus: GetSystemStatus;
  /** `system.hardware`: what this PC runs locally (the last read, or a fresh one with `refresh`). */
  readHardware: ReadHardware['report'];
  /** Answers at once and stops the studio right after (`studio down`). */
  shutdown: (input: ShutdownInput) => ShutdownResult | Promise<ShutdownResult>;
  /** `system.switchDataFolder`: the studio serves another data folder in this process (the shell's call only). */
  switchDataFolder: (input: SwitchDataFolderInput) => Promise<SwitchDataFolderResult>;
  /** What an agent may not reach: the anonymous session's ids, queue entries and events. */
  scope: AnonymousScope;
  /** The model memory: `memory.*`, and the `system.load` / `system.free` aliases. */
  memory: MemoryRoutes;
  /** Stops every engine that is up, whoever started it (`system.stopEngine`). */
  stopEngines: () => Promise<readonly EngineKind[]>;
  /** Starts the GPU engines with no job (`system.startEngine`). */
  startEngines: () => Promise<readonly EngineKind[]>;
  ensureThread: EnsureThread;
  getThread: GetThread;
  submitPostProcess: SubmitPostProcess;
  listLoras: ListLoras;
  loraRecommended: LoraRecommended;
  /** `loras.hubList | hubFacets | hubDetail | download | cancelDownload`. */
  loraHub: LoraHubRoutes;
  openLoraFolder: OpenLoraFolder;
  setLoraTriggerWords: SetLoraTriggerWords;
  /** `prompt.correct`: the configured chat model rewrites the prompts; an LLM task of the GPU queue. */
  correctPrompt: LeasedCall<PromptCorrectInput, PromptCorrection>;
  /** `prompt.describe`: the vision model reads a frame's picture back into a prompt; an LLM task of the GPU queue. */
  describePrompt: LeasedCall<PromptDescribeInput, PromptDescription>;
  /** `prompt.detail`: the vision model writes a prompt per detail area from its crop; one LLM task of the GPU queue for all the crops. */
  detailPrompts: LeasedCall<PromptDetailInput, PromptDetail>;
  streamEvents: StreamEvents;
  /** Aborted when the studio stops, so open event streams end instead of holding it up. */
  stopping: AbortSignal;
}

/**
 * Each event with its id as the SSE `id:` field, so a client's `Last-Event-ID` (oRPC's
 * `lastEventId`) names the last event it got. The stream ends before the first event `stillAllowed` refuses.
 */
async function* withSseIds(
  events: AsyncIterable<StudioEvent>,
  stillAllowed: () => boolean,
  view: (event: StudioEvent) => StudioEvent | undefined,
): AsyncGenerator<StudioEvent> {
  for await (const event of events) {
    // the password gate: a stream opened before the password was set, changed or switched off ends at the next event
    if (!stillAllowed()) {
      return;
    }
    const seen = view(event);
    if (seen !== undefined) {
      yield withEventMeta(seen, { id: String(event.id) });
    }
  }
}

/**
 * An event as the caller of `context` may see it: `undefined` when it names the other side's workspace, the queue's and the
 * memory's rewritten to the caller's side, and `settings.changed` carrying the settings `settings.get` would give it.
 */
const eventFor =
  (context: unknown, scope: Pick<AnonymousScope, 'viewFor'>) =>
  (event: StudioEvent): StudioEvent | undefined => {
    const seen = scope.viewFor(sideIn(context), seesNormalOnly(context)).event(event);
    return seen?.type === 'settings.changed'
      ? { ...seen, data: settingsFor(seen.data, context) }
      : seen;
  };

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The handlers of the `threads` group. */
const threadsRouter = (os: Implementer, deps: Pick<RouterDeps, 'ensureThread' | 'getThread'>) => ({
  threads: {
    ensure: os.threads.ensure.handler(({ input }) => deps.ensureThread(input)),
    get: os.threads.get.handler(({ input }) => deps.getThread(input)),
  },
});

/**
 * The oRPC router for the whole contract. Each handler only calls a use
 * case; errors become contract errors in the handler's client interceptor (`rpc/errors.ts`).
 */
export const createRouter = (deps: RouterDeps): StudioRouter => {
  const { streamEvents, stopping } = deps;
  const os = implement(apiContract);
  return os.router({
    ...systemRouter(os, deps),
    ...modelServicesRouter(os, deps),
    ...agentRouter(os, deps),
    ...agentSectionRouter(os, deps),
    ...httpsRouter(os, deps),
    ...frameRouter(os, deps),
    ...helpersRouter(os, deps),
    ...projectsRouter(os, deps),
    ...queueRouter(os, deps),
    ...workspacesRouter(os, deps),
    ...threadsRouter(os, deps),
    ...generateRouter(os, deps),
    postprocess: {
      run: os.postprocess.run.handler(({ input, context }) =>
        deps.submitPostProcess({
          ...authored(input, context),
          ifNotLoaded: input.ifNotLoaded ?? ifNotLoadedOf(context),
        }),
      ),
    },
    loras: {
      list: os.loras.list.handler(({ input }) => deps.listLoras(input)),
      recommended: os.loras.recommended.handler(({ input }) => deps.loraRecommended(input)),
      openFolder: os.loras.openFolder.handler(() => deps.openLoraFolder()),
      setTriggerWords: os.loras.setTriggerWords.handler(({ input }) =>
        deps.setLoraTriggerWords(input),
      ),
      hubList: os.loras.hubList.handler(({ input }) => deps.loraHub.hubList(input)),
      hubFacets: os.loras.hubFacets.handler(({ input }) => deps.loraHub.hubFacets(input)),
      hubDetail: os.loras.hubDetail.handler(({ input }) => deps.loraHub.hubDetail(input)),
      download: os.loras.download.handler(({ input }) => deps.loraHub.download(input)),
      cancelDownload: os.loras.cancelDownload.handler(({ input }) =>
        deps.loraHub.cancelDownload(input),
      ),
      delete: os.loras.delete.handler(({ input, context }) =>
        deps.deletion.loras.delete(input, isLead(context)),
      ),
      undoDelete: os.loras.undoDelete.handler(({ input }) => deps.deletion.loras.undoDelete(input)),
    },
    prompt: {
      correct: os.prompt.correct.handler(({ input, signal, context }) =>
        deps.correctPrompt(input, signal, llmAuthorOf(context)),
      ),
      describe: os.prompt.describe.handler(({ input, signal, context }) =>
        deps.describePrompt(input, signal, llmAuthorOf(context)),
      ),
      detail: os.prompt.detail.handler(({ input, signal, context }) =>
        deps.detailPrompts(input, signal, llmAuthorOf(context)),
      ),
    },
    ...llmRouter(os, deps),
    ...memoryRouter(os, deps.memory, deps.scope, () => deps.listModels()),
    ...modelsRouter(os, deps),
    ...settingsRouter(os, deps),
    ...libraryRouter(os, deps, deps.scope),
    ...collectionsRouter(os, deps),
    ...storageRouter(os, deps),
    ...transferRouter(os, deps),
    ...updateRouter(os, deps),
    ...cloudRouter(os, deps),
    ...boardRouter(os, deps),
    ...draftRouter(os, deps),
    ...uiRouter(os, deps),
    events: os.events.handler(({ lastEventId, signal, context }) => {
      const after = parseLastEventId(lastEventId);
      const until = signal === undefined ? stopping : AbortSignal.any([signal, stopping]);
      const view = eventFor(context, deps.scope);
      return withSseIds(
        streamEvents(after, until, (event) => view(event) !== undefined),
        callerIn(context).stillAllowed ?? (() => true),
        view,
      );
    }),
  });
};

/** What `buildRouter` builds: every use case but `https.status` (the doors it reads are `wire`'s) and the `storage` group (it calls the router's own guarded purge, so `wire` wires it after). */
export type BuiltRouterDeps = Omit<
  RouterDeps,
  'https' | keyof StorageRoutes | keyof UpdateRoutes | keyof TransferRoutes
>;

/**
 * The router `createRouter` builds, named by the contract rather than inferred from its handlers: the inferred type is too long
 * for a declaration to hold, and spelling it out costs the type check's incremental build most of its time.
 */
export type StudioRouter = Router<typeof apiContract, Context>;
