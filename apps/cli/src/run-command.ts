import {
  DEFAULT_THREAD_SLUG,
  GenerationRequestSchema,
  ProjectSchema,
  SANDBOX_SLUG,
  SlugSchema,
  SubmitResultSchema,
  ThreadSchema,
} from '@onart/contracts';

import { withAreaRoutes } from './area-route.ts';
import { CliAbort, invalidInput, invalidSchema, notFound } from './failure.ts';
import { defaultModelOf, studioModels } from './models-command.ts';
import { layerFlags } from './run-flags.ts';
import {
  imageSource,
  namedSources,
  optionalImage,
  resolveImage,
  resolveNamed,
} from './run-images.ts';
import { storedRunFlags } from './run-from.ts';
import { cliAuthorOf, inferMode, parseBoxes } from './run-input.ts';
import { matrixOf, matrixRequests, runMatrix } from './run-matrix.ts';
import { recommendedFor } from './run-recommended.ts';
import { findSavedProfile, isModelProfile, savedProfileFlags } from './run-profile.ts';
import { shapeOf, withFlags } from './run-prepared.ts';
import { styleTextOf } from './run-style.ts';
import { ask, askChange, succeed } from './studio-call.ts';
import { submitNote, withNotes } from './submit-note.ts';
import { readText } from './text-input.ts';
import { helperBound, waitForTurn, waitSettings } from './wait.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';
import type { RunFlags } from './run-flags.ts';
import type { Prepared, Shape } from './run-prepared.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { GenerationRequest, ImageRef, ModelModeInfo, Project } from '@onart/contracts';

/**
 * A `--project` / `--thread` value as a slug, `fallback` when not given.
 * @throws {RangeError} when it is not a slug.
 */
export const slugOf = (value: string | undefined, fallback: string, option: string): string => {
  const slug = SlugSchema.safeParse(value ?? fallback);
  if (!slug.success) {
    throw new RangeError(
      `--${option} "${value ?? ''}" is not a slug (lowercase words and hyphens)`,
    );
  }
  return slug.data;
};

/**
 * A required `--project` value as a slug: no project is the default (the "sandbox" seed can be deleted).
 * @throws {RangeError} when it is absent or not a slug.
 */
export const projectSlugOf = (value: string | undefined): string => {
  if (value === undefined) {
    throw new RangeError(
      '--project <slug> is required: no project is the default (`onart project list` names them)',
    );
  }
  return slugOf(value, value, 'project');
};

/** `--name` as a slug: lowercase, every run of other characters becomes one hyphen (`Red_Scarf` is `red-scarf`). */
const topicOf = (name: string | undefined): string | undefined => {
  if (name === undefined) {
    return undefined;
  }
  const slug = SlugSchema.safeParse(
    name
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/^-+|-+$/g, ''),
  );
  if (!slug.success) {
    throw new RangeError(
      `--name "${name}" has no usable letters or digits (at most 64 characters)`,
    );
  }
  return slug.data;
};

/** Reads and checks every option that needs no studio call. */
async function prepare(
  flags: RunFlags,
  io: CliEnvironment,
  defaultAuthor: string,
): Promise<(Prepared & Shape) | CliFailure> {
  try {
    const readers = { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME, readStdin: io.readStdin };
    const prompt = await readText(
      { name: 'prompt', inline: flags.prompt, file: flags.promptFile },
      readers,
    );
    // an area edit needs no words: each painted kind runs its default text, which the studio resolves
    const areaEdit = flags.init !== undefined && flags.mask !== undefined;
    if (prompt === undefined && !areaEdit) {
      throw new RangeError(
        'A prompt is required: --prompt "…" or --prompt-file <path|-> (only --init with --mask runs without one)',
      );
    }
    const mask = flags.mask === undefined ? undefined : imageSource(flags.mask, io);
    const negative = await readText(
      { name: 'negative', inline: flags.negative, file: flags.negativeFile },
      readers,
    );
    const detailPrompt = await readText(
      { name: 'detail-prompt', inline: flags.detailPrompt, file: flags.detailPromptFile },
      readers,
    );
    const boxText = await readText(
      { name: 'boxes', inline: undefined, file: flags.boxes, fileOption: 'boxes' },
      readers,
    );
    return {
      projectSlug: slugOf(flags.project, SANDBOX_SLUG, 'project'),
      threadSlug: slugOf(flags.thread, DEFAULT_THREAD_SLUG, 'thread'),
      topic: topicOf(flags.name),
      model: flags.model,
      mode: flags.mode,
      prompt: prompt ?? '',
      negative,
      refs: (flags.ref ?? []).map((input) => imageSource(input, io)),
      init: flags.init === undefined ? undefined : imageSource(flags.init, io),
      mask,
      named: namedSources(flags.image, io),
      ...shapeOf(flags),
      author: cliAuthorOf(flags.author, defaultAuthor),
      flags: {
        ...flags,
        detailPrompt,
        detailPromptFile: undefined,
        boxes: undefined,
        boxList: boxText === undefined ? flags.boxList : parseBoxes(boxText),
      },
    };
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
}

/**
 * The project with this slug.
 * @throws {CliAbort} `NOT_FOUND` (exit 1) when the studio knows none, or a failed call.
 */
export async function findProject(ctx: StudioContext, slug: string): Promise<Project> {
  const projects = await ask(ctx, 'projects.list', ProjectSchema.array(), (client, options) =>
    client.projects.list(undefined, options),
  );
  const project = projects.find((one) => one.slug === slug);
  if (project === undefined) {
    throw new CliAbort(
      notFound(`No project "${slug}"; known: ${projects.map((one) => one.slug).join(', ')}`, {
        project: slug,
      }),
    );
  }
  return project;
}

/** The fields that are set: an unset option stays out of the request instead of being `undefined`. */
export const compact = (fields: Record<string, unknown>): Record<string, unknown> | undefined => {
  const set = Object.entries(fields).filter(([, value]) => value !== undefined);
  return set.length === 0 ? undefined : Object.fromEntries(set);
};

/**
 * The model: `--model`, else the project's default, else the studio's (core marks it in `models.list`).
 * @throws {CliAbort} `INVALID_INPUT` when the studio marks none.
 */
async function modelFor(ctx: StudioContext, prepared: Prepared, project: Project): Promise<string> {
  const model =
    prepared.model ?? project.defaultModel ?? defaultModelOf(await studioModels(ctx))?.id;
  if (model === undefined) {
    throw new CliAbort(
      invalidInput(
        `No model is installed or marked default: pass --model <id> (onart models lists them; onart models --catalog lists what can be downloaded), or give the project "${project.slug}" a default (onart project add … --model)`,
      ),
    );
  }
  return model;
}

/**
 * The modes of `model` as `models.list` describes them, from which `inferMode` picks by what each takes; asked only when no
 * `--mode` is given. Undefined when the model is not listed, or the studio cannot answer: the modes only choose a default, so
 * the request goes on under the conventional names and the studio answers it by its own words.
 */
export const modesFor = async (
  ctx: StudioContext,
  model: string,
): Promise<ModelModeInfo[] | undefined> => {
  try {
    return (await studioModels(ctx)).find((one) => one.id === model)?.modes;
  } catch (error) {
    if (error instanceof CliAbort) {
      return undefined;
    }
    throw error;
  }
};

/** The request from the options, the project and the resolved images; checked against the contract. */
function requestFrom(
  prepared: Prepared & Shape,
  where: {
    project: Project;
    model: string;
    threadId: GenerationRequest['threadId'];
    style: string | undefined;
    /** The model's modes, asked only when no `--mode` is given: `inferMode` picks among them by what each takes. */
    modes?: readonly ModelModeInfo[] | undefined;
  },
  images: {
    refs: ImageRef[];
    init?: ImageRef | undefined;
    mask?: ImageRef | undefined;
    named: Record<string, ImageRef[]>;
  },
): GenerationRequest {
  const { flags } = prepared;
  const { project, model, threadId, style, modes } = where;
  const { refs, init } = images;
  const parsed = GenerationRequestSchema.safeParse(
    compact({
      projectId: project.id,
      threadId,
      author: prepared.author,
      model,
      mode:
        prepared.mode ??
        inferMode({
          hasInit: init !== undefined,
          hasMask: images.mask !== undefined,
          refCount: refs.length,
          names: Object.keys(images.named),
          modes,
        }),
      prompt: prepared.prompt,
      topic: prepared.topic,
      negative: prepared.negative,
      style,
      refs: refs.length === 0 ? undefined : refs,
      init,
      mask: images.mask,
      remove: flags.remove,
      boxes: flags.boxList,
      images: Object.keys(images.named).length === 0 ? undefined : images.named,
      loras: prepared.loras.length === 0 ? undefined : prepared.loras,
      profile: flags.profile,
      aspect: prepared.aspect,
      size: flags.size,
      seeds: prepared.seeds,
      transparent: flags.transparent === true ? true : undefined,
      strength: flags.strength,
      detail: compact({
        strength: flags.detailStrength,
        prompt: flags.detailPrompt,
        areas: flags.detailAreas,
      }),
      advanced: compact({
        steps: flags.steps,
        cfg: flags.cfg,
        sampler: flags.sampler,
        scheduler: flags.scheduler,
        params: prepared.params,
      }),
      force: flags.force === true ? true : undefined,
      asVersion: flags.asVersion === true ? true : undefined,
      of: flags.of,
      ifNotLoaded: flags.ifNotLoaded,
    }),
  );
  if (!parsed.success) {
    throw new CliAbort(invalidSchema('Invalid request', parsed.error.issues));
  }
  return parsed.data;
}

/** The options after `--profile`, and what to tell the caller about it. */
interface ProfileOutcome {
  readonly prepared: Prepared & Shape;
  readonly warnings: readonly string[];
}

/**
 * `--profile <name>` against the user's saved profiles. A profile of the model — a built-in one or its own — comes
 * first and goes to the studio as it is; a saved profile of that name is not used, and a warning says so. A name that is none of
 * those and is one of the user's saved profiles brings the options the panel would send for it, under the options the caller
 * gave and over those `--from` brought. The model is the options' own, else the project's, else the studio's default.
 * @throws {CliAbort} when a studio call fails.
 */
async function withSavedProfile(
  ctx: StudioContext,
  prepared: Prepared & Shape,
  project: Project,
  layers: { stored: RunFlags | undefined; given: RunFlags },
): Promise<ProfileOutcome | CliFailure> {
  const { stored, given } = layers;
  if (given.profile === undefined) {
    return { prepared, warnings: [] };
  }
  const model = await modelFor(ctx, prepared, project);
  const saved = await findSavedProfile(ctx, model, given.profile);
  if (saved === undefined) {
    return { prepared, warnings: [] };
  }
  const info = (await studioModels(ctx)).find((one) => one.id === model);
  if (info === undefined) {
    return { prepared, warnings: [] };
  }
  if (isModelProfile(given.profile, info)) {
    return {
      prepared,
      warnings: [
        `the saved profile "${saved.name}" was not used: "${given.profile}" is a profile of the model, which comes first; rename the saved one to use it`,
      ],
    };
  }
  const overlay = savedProfileFlags(saved, info, (prepared.negative ?? '') !== '');
  const flags = layerFlags(layerFlags(stored ?? {}, overlay), { ...given, profile: undefined });
  const withProfile = withFlags({ ...prepared, model }, flags);
  return 'error' in withProfile ? withProfile : { prepared: withProfile, warnings: [] };
}

/**
 * `--lora-recommended`: what the run's LoRAs recommend on its model (`recommendedRun`) laid over the options and the prompt, under what
 * the caller gave by hand. Without the option, or with no LoRA, the outcome is the one it got.
 * @throws {CliAbort} when a studio call fails (`NOT_FOUND` for a LoRA that is not installed).
 */
async function withRecommended(
  ctx: StudioContext,
  outcome: ProfileOutcome,
  layers: { project: Project; given: RunFlags },
): Promise<ProfileOutcome | CliFailure> {
  const { prepared } = outcome;
  if (prepared.flags.loraRecommended !== true) {
    return outcome;
  }
  const model = await modelFor(ctx, prepared, layers.project);
  const run = await recommendedFor(ctx, {
    model,
    info: (await studioModels(ctx)).find((one) => one.id === model),
    uses: prepared.loras,
    basis: {
      flags: prepared.flags,
      given: layers.given,
      prompt: prepared.prompt,
      negativeOn: (prepared.negative ?? '') !== '',
    },
  });
  const next = withFlags({ ...prepared, prompt: run.prompt }, run.flags);
  return 'error' in next
    ? next
    : { prepared: next, warnings: [...outcome.warnings, ...run.warnings] };
}

/** The options a saved profile and `--lora-recommended` bring, in that order. */
async function withLayers(
  ctx: StudioContext,
  prepared: Prepared & Shape,
  project: Project,
  layers: { stored: RunFlags | undefined; given: RunFlags },
): Promise<ProfileOutcome | CliFailure> {
  const profiled = await withSavedProfile(ctx, prepared, project, layers);
  return 'error' in profiled
    ? profiled
    : withRecommended(ctx, profiled, { project, given: layers.given });
}

/**
 * `onart run`: finds the project, makes sure the thread exists, imports `--ref` / `--init` /
 * `--mask` files as assets, submits one generation request (`generate.submit`) and prints the
 * submit result, or with `--wait` the finished jobs and frames (`waitForTurn`). `--from` starts from the
 * request a frame came from (`storedRunFlags`) and the options override it; `--profile` may name one of the user's saved profiles.
 * `--expand` submits one request per combination of the prompt's `{a|b}` groups (`runMatrix`).
 * @throws {CliAbort} when a studio call fails; `withStudio` turns it into the outcome.
 */
export async function runCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  given: RunFlags,
): Promise<CliOutcome> {
  const { flags: stored, warnings: fromWarnings } = await storedRunFlags(ctx, given);
  const flags = stored === undefined ? given : layerFlags(stored, given);
  const first = await prepare(flags, io, ctx.author);
  if ('error' in first) {
    return first;
  }
  const project = await findProject(ctx, first.projectSlug);
  const profiled = await withLayers(ctx, first, project, { stored, given });
  if ('error' in profiled) {
    return profiled;
  }
  const { prepared } = profiled;
  // `--expand`: checked before anything is created or queued (the total counts the seeds a saved profile brought)
  const matrix =
    prepared.flags.expand === true ? matrixOf(prepared.prompt, prepared.seeds) : undefined;
  if (matrix !== undefined && 'error' in matrix) {
    return matrix;
  }
  const style = await styleTextOf(ctx, project, prepared.flags);
  const thread = await ask(ctx, 'threads.ensure', ThreadSchema, (client, options) =>
    client.threads.ensure({ projectId: project.id, slug: prepared.threadSlug }, options),
  );
  const images = {
    refs: await Promise.all(prepared.refs.map((source) => resolveImage(ctx, project, source))),
    init: await optionalImage(ctx, project, prepared.init),
    mask: await optionalImage(ctx, project, prepared.mask),
    named: await resolveNamed(ctx, project, prepared.named),
  };
  const model = await modelFor(ctx, prepared, project);
  const modes = prepared.mode === undefined ? await modesFor(ctx, model) : undefined;
  const request = requestFrom(
    prepared,
    { project, model, threadId: thread.id, style, modes },
    images,
  );
  const where = { projectId: project.id, threadId: thread.id };
  // the areas with no text of their own follow the profile's routes: the assistant writes them, or the kind's ready text stands
  const routed = await withAreaRoutes(ctx, request, {
    projectId: project.id,
    bound: helperBound(prepared.flags.waitTimeout, io),
  });
  const warnings = [...fromWarnings, ...profiled.warnings, ...routed.warnings];
  if (matrix !== undefined) {
    const wait =
      prepared.flags.wait === true ? waitSettings(prepared.flags.waitTimeout, io) : undefined;
    const requests = matrixRequests(routed.request, matrix);
    return runMatrix(ctx, { requests, warnings, wait }, where);
  }
  const result = await askChange(ctx, 'generate.submit', SubmitResultSchema, (client, options) =>
    client.generate.submit(routed.request, options),
  );
  const submitted = withNotes(result, warnings);
  if (prepared.flags.wait !== true) {
    return succeed({ ...where, ...submitted }, submitNote(submitted));
  }
  return waitForTurn(ctx, submitted, waitSettings(prepared.flags.waitTimeout, io), where);
}
