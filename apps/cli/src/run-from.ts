import {
  FrameIdSchema,
  FrameSchema,
  isGeneratedFrame,
  otherModelRequest,
  ProjectSchema,
  ThreadSchema,
  TurnSchema,
} from '@onart/contracts';
import { z } from 'zod';

import { CliAbort, invalidInput, unsupportedByModel } from './failure.ts';
import { studioModels } from './models-command.ts';
import { imageSpecs, loraSpec, paramSpecs } from './run-input.ts';
import { ask } from './studio-call.ts';

import type { RunFlags } from './run-flags.ts';
import type { StudioContext } from './studio-call.ts';
import type {
  GeneratedFrame,
  ModelInfo,
  RetargetDrop,
  StoredGenerationRequest,
} from '@onart/contracts';

/** The answer of `threads.get`. */
export const ThreadFeedSchema = z.object({ thread: ThreadSchema, turns: z.array(TurnSchema) });

/** The size of a request's aspect as the options that give it: a ratio `--aspect`, or an exact `--width` / `--height`. */
const aspectFlags = (aspect: StoredGenerationRequest['aspect']): RunFlags =>
  aspect === undefined
    ? {}
    : typeof aspect === 'string'
      ? { aspect }
      : { width: aspect.width, height: aspect.height };

/**
 * The options that rebuild `request`, with the project and the thread by slug. No seed: a re-run is a new variant (like the
 * user's Generate again); `--seed <n>` keeps one.
 */
const flagsOfRequest = (
  request: StoredGenerationRequest,
  where: { project: string; thread: string },
): RunFlags => ({
  ...where,
  model: request.model,
  mode: request.mode,
  prompt: request.prompt,
  name: request.topic,
  negative: request.negative,
  styleText: request.style,
  ref: request.refs,
  init: request.init,
  mask: request.mask,
  image: imageSpecs(request.images),
  lora: request.loras?.map(loraSpec),
  strength: request.strength,
  detailStrength: request.detail?.strength,
  detailPrompt: request.detail?.prompt,
  detailAreas: request.detail?.areas,
  remove: request.remove,
  boxList: request.boxes,
  profile: request.profile,
  ...aspectFlags(request.aspect),
  size: request.size,
  steps: request.advanced?.steps,
  cfg: request.advanced?.cfg,
  sampler: request.advanced?.sampler,
  scheduler: request.advanced?.scheduler,
  param: paramSpecs(request.advanced?.params),
  transparent: request.transparent,
  of: request.of,
});

/** What `--from` brings: the options of the stored request, and what the other model did not take of it. */
export interface StoredRun {
  /** Absent when no `--from` was given. */
  readonly flags: RunFlags | undefined;
  readonly warnings: readonly string[];
}

/** The words that say what a request lost on its way to `target`: the fields not carried, and a size fitted to the limits. */
const dropWarnings = (target: ModelInfo, dropped: readonly RetargetDrop[]): string[] => {
  const lost = dropped.filter((field) => field !== 'size');
  return [
    ...(lost.length === 0 ? [] : [`not carried to ${target.id}: ${lost.join(', ')}`]),
    ...(dropped.includes('size') ? [`the size was fitted to the limits of ${target.id}`] : []),
  ];
};

/** The frame a `--from` names, the request of its turn and where it ran (by slug). */
interface Origin {
  readonly frame: GeneratedFrame;
  readonly request: StoredGenerationRequest;
  readonly where: { project: string; thread: string };
}

/**
 * The generated frame of `id`, the stored request of its turn and its project and thread.
 * @throws {CliAbort} `INVALID_INPUT` for a bad id, an imported picture or a frame a procedure made (`onart pp`): they
 * have no request to run again; `NOT_FOUND` for an unknown frame.
 */
async function originOf(ctx: StudioContext, id: string): Promise<Origin> {
  const frameId = FrameIdSchema.safeParse(id);
  if (!frameId.success) {
    throw new CliAbort(invalidInput(`--from "${id}" is not a frame id (frm_...)`));
  }
  const frame = await ask(ctx, 'frames.get', FrameSchema, (client, options) =>
    client.frames.get({ id: frameId.data }, options),
  );
  if (!isGeneratedFrame(frame)) {
    throw new CliAbort(
      invalidInput(`${id} is an imported picture: it has no request to run again`),
    );
  }
  const feed = await ask(ctx, 'threads.get', ThreadFeedSchema, (client, options) =>
    client.threads.get({ id: frame.threadId }, options),
  );
  const turn = feed.turns.find((one) => one.id === frame.turnId);
  if (turn?.kind !== 'generate') {
    throw new CliAbort(
      invalidInput(
        `${id} was made by a procedure (mode ${frame.mode}): run its source frame again, or use onart pp`,
      ),
    );
  }
  const projects = await ask(ctx, 'projects.list', ProjectSchema.array(), (client, options) =>
    client.projects.list(undefined, options),
  );
  const project = projects.find((one) => one.id === frame.projectId);
  return {
    frame,
    request: turn.request,
    where: { project: project?.slug ?? frame.projectId, thread: feed.thread.slug },
  };
}

/**
 * `onart run --from <frm_...>` (`given.from`): the options that make the request the frame came from (the stored request of its turn
 * in the frame's project and thread, with no seed: the run gets a new random one). The caller layers its own options over them.
 * With a `given.model` that is not the stored one, the request is the one «the same frame on another model» sends
 * (`otherModelRequest`): fitted to that model, the frame's seed, `of` the frame, and the fields it did not take as `warnings`.
 * @throws {CliAbort} what `originOf` throws; `UNSUPPORTED_BY_MODEL` when no mode of the other model takes the request's pictures.
 */
export async function storedRunFlags(ctx: StudioContext, given: RunFlags): Promise<StoredRun> {
  if (given.from === undefined) {
    return { flags: undefined, warnings: [] };
  }
  const { frame, request, where } = await originOf(ctx, given.from);
  // a model the studio does not list is left to the studio's own refusal
  const target =
    given.model === undefined || given.model === request.model
      ? undefined
      : (await studioModels(ctx)).find((one) => one.id === given.model);
  if (target === undefined) {
    return { flags: flagsOfRequest(request, where), warnings: [] };
  }
  const fitted = otherModelRequest(frame, request, target);
  if (!fitted.ok) {
    throw new CliAbort(
      unsupportedByModel(fitted.issues.map((issue) => issue.message).join('; '), {
        reason: fitted.issues[0]?.code,
        mode: request.mode,
        issues: fitted.issues,
      }),
    );
  }
  return {
    flags: { ...flagsOfRequest(fitted.request, where), seed: String(frame.seed), of: frame.id },
    warnings: dropWarnings(target, fitted.dropped),
  };
}
