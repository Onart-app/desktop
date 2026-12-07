/**
 * The submit side of the router: a generation request and a post-process, both ending in the scheduler's queue, each judged by
 * the model memory and (for a remote model) by the user's cloud settings. Split out of `build-router.ts` for its size limit.
 */
import { AppError } from '@onart/contracts';
import {
  areaTextsOf,
  makeFrameSize,
  makeJobOwnFiles,
  makeMoreFrames,
  makeResolveFollowing,
  makeSubmitGeneration,
  makeSubmitPostProcess,
} from '@onart/core';
import { randomIds, randomSeeds, systemClock } from '@onart/infra';

import { helperDoorsOf } from './helper-picks.ts';
import { maskReader } from './llm.ts';
import { guardLocalSubmit } from './local-post.ts';
import { agentsMaySpendOf } from './settings-cloud.ts';
import { promptSetOfProject } from './settings-prompts.ts';
import { onFramesEngine } from './submit-support.ts';

import type { RouterContext } from './router-context.ts';
import type { ModelId, ProjectId, TurnId } from '@onart/contracts';
import type {
  FollowRefs,
  MoreFrames,
  SetMainFrame,
  SubmitGeneration,
  UpdateGate,
} from '@onart/core';

/** What both submits read of the model memory: the parts a job loads, and what is held, loading and offered now. */
const memoryReads = ({ modelMemory, partsOf }: Pick<RouterContext, 'modelMemory' | 'partsOf'>) => ({
  partsOf,
  held: modelMemory.submit.held,
  loading: modelMemory.submit.loading,
  offerFor: modelMemory.submit.offerFor,
  autoLoad: modelMemory.submit.autoLoad,
});

/** What both submits are built from besides their own checks: the rows, the queue's enqueue, the clock and the memory reads. */
const commonDeps = (
  context: Pick<
    RouterContext,
    'stores' | 'bus' | 'setup' | 'adapters' | 'scheduler' | 'runLocal' | 'modelMemory' | 'partsOf'
  >,
  setMain: SetMainFrame,
) => ({
  threads: context.stores.threads,
  turns: context.stores.turns,
  jobs: context.stores.jobs,
  frames: context.stores.frames,
  adapters: context.adapters,
  engines: context.setup.registry,
  ids: randomIds,
  clock: systemClock,
  bus: context.bus,
  enqueue: context.scheduler.enqueue,
  runLocal: context.runLocal,
  ...memoryReads(context),
  setMain,
});

/**
 * The submit side: a generation request and a post-process, both ending in the scheduler's queue. A submit whose model is not
 * in memory is judged by the memory (`partsOf`, `held`, `loading`, `offerFor`); a refusal names each missing
 * model by its display name (`details.missing[].name`), not by the file the engine would read.
 */
const unguardedSubmits = (
  context: RouterContext,
  followRefs: FollowRefs,
  setMain: SetMainFrame,
) => {
  const { stores, adapters, setup, loras, chosenVariants, missingFiles, modelMemory } = context;
  const { helperHub, modelFiles, settings, scope } = context;
  const { projects, frames, assets, sessionPictures: session } = stores;
  // a picture about to follow is answered from its row: `generate.size` imports nothing, and a submit only past its refusals
  const resolveImages = makeResolveFollowing({ frames, assets, projects, session });
  const common = commonDeps(context, setMain);
  const generationDeps = {
    ...common,
    // the mask of a detail request is read for its green areas through the one reader of stored pictures
    readMaskChannel: maskReader({ frames, assets, frameBytes: stores.frameBytes }),
    // the texts of «Промти» an area with no text of its own is drawn from, of the project's workspace and read at every submit
    areaTexts: (projectId: ProjectId) =>
      areaTextsOf(promptSetOfProject(settings.config, stores)(projectId)),
    projects,
    folderGone: stores.folderGone,
    resolveImages,
    followRefs,
    resolveLoras: loras.catalog.resolve,
    seeds: randomSeeds,
    chosenVariants,
    missingFiles,
    // the files the engine's own loaders read inside a job: the placement of its movable parts does not change them
    ownFilesOf: makeJobOwnFiles({ adapters, engines: setup.registry }),
    // a remote model is paid and sends the prompt away: never from the anonymous session, from an agent only on the user's switch
    isSessionProject: (projectId: ProjectId) => scope.hidden(projectId),
    agentsMaySpend: () => agentsMaySpendOf(settings.config()),
    // the monthly limit and the price: a request past the limit is refused before anything is stored
    spend: context.spend.ports,
  };
  const labelOf = (model: ModelId | undefined) =>
    model === undefined ? undefined : adapters.get(model)?.manifest.label;
  /** The model a raised request runs on: its turn's, read here so the memory is judged afresh (as a submit's is). */
  const modelOfTurn = (turnId: TurnId): ModelId | undefined => {
    const turn = stores.turns.findById(turnId);
    return turn?.kind === 'generate' ? turn.request.model : undefined;
  };
  const submitGeneration: SubmitGeneration = named(
    makeSubmitGeneration(generationDeps),
    (request) => labelOf(request.model),
  );
  const moreFrames: MoreFrames = named(makeMoreFrames(generationDeps), (input) =>
    labelOf(modelOfTurn(input.turnId)),
  );
  const submitPostProcess = makeSubmitPostProcess({
    ...common,
    missingFiles,
    ...helperDoorsOf({ helperHub, modelFiles, settings, stores, modelMemory }),
  });
  // Both submits judge memory on a fresh reading (the queue's `held` reads the bridge's last one).
  return {
    frameSize: makeFrameSize({ adapters, resolveImages }),
    submitGeneration: ((request, caller) =>
      modelMemory.submit.during(request.model, () =>
        submitGeneration(request, caller),
      )) satisfies SubmitGeneration,
    moreFrames: ((input, caller) =>
      modelMemory.submit.during(modelOfTurn(input.turnId), () =>
        moreFrames(input, caller),
      )) satisfies MoreFrames,
    submitPostProcess: onFramesEngine(frames, modelMemory, submitPostProcess),
  };
};

/**
 * The three submits behind the update's door: while the act copies and stops, a new request, more frames and a post-process are
 * refused (`CONFLICT` `updating`), so the stop cuts none and no frame lands in a session the stop would end.
 */
const guardUpdating = (
  submits: ReturnType<typeof unguardedSubmits>,
  gate: UpdateGate,
): ReturnType<typeof unguardedSubmits> => ({
  ...submits,
  submitGeneration: (request, caller) =>
    gate.guard(() => submits.submitGeneration(request, caller)),
  moreFrames: (input, caller) => gate.guard(() => submits.moreFrames(input, caller)),
  submitPostProcess: (request) => gate.guard(() => submits.submitPostProcess(request)),
});

/**
 * The submits as the router calls them: behind the update's door, and a local procedure's through the gallery move's guard
 * (`guardLocalSubmit`).
 */
export const buildSubmits = (
  context: RouterContext,
  followRefs: FollowRefs,
  setMain: SetMainFrame,
) =>
  guardLocalSubmit(
    guardUpdating(unguardedSubmits(context, followRefs, setMain), context.updating),
    context.galleryMove,
  );

/**
 * Gives the diffusion part of each `MODEL_NOT_LOADED` missing part the model's display name from the catalog:
 * the core names every part by its file or the loader's class, which a person does not know. The text encoder, the VAE and
 * the other parts keep their own file names (`memory-parts`' `nameOf`), so Qwen's three parts read as three things.
 */
const named =
  <Input, Caller, Result>(
    submit: (input: Input, caller?: Caller) => Promise<Result>,
    labelOf: (input: Input) => string | undefined,
  ) =>
  async (input: Input, caller?: Caller): Promise<Result> => {
    try {
      return await submit(input, caller);
    } catch (error) {
      const label = labelOf(input);
      if (
        !(error instanceof AppError) ||
        error.code !== 'MODEL_NOT_LOADED' ||
        label === undefined
      ) {
        throw error;
      }
      const missing: unknown = error.details?.missing;
      if (!Array.isArray(missing)) {
        throw error;
      }
      const renamed = missing.map((part: Record<string, unknown>) =>
        part.role === 'diffusion' ? { ...part, name: label } : part,
      );
      throw new AppError(error.code, error.message, {
        details: { ...error.details, missing: renamed },
      });
    }
  };
