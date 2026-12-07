import {
  CancelResultSchema,
  FreeResultSchema,
  JobIdSchema,
  JobSchema,
  JobsListInputSchema,
  JOB_STATES,
  LlmInstalledListSchema,
  LlmServerStatusSchema,
  LoraEntrySchema,
  LoraRecommendationSchema,
  ModelIdSchema,
  ProjectAddInputSchema,
  ProjectContentsSchema,
  ProjectDeletedSchema,
  ProjectIdSchema,
  ProjectRelocatedSchema,
  ProjectRelocateInputSchema,
  ProjectEntrySchema,
  ProjectSchema,
  QueueStatusSchema,
  SettingsGetResultSchema,
  SkipResultSchema,
  StartEngineResultSchema,
  StopEngineResultSchema,
  TERMINAL_JOB_STATES,
  TurnIdSchema,
} from '@onart/contracts';

import { CliAbort, invalidInput, isFailure, parseInput } from './failure.ts';
import { defaultModelOf, studioModels } from './models-command.ts';
import { windowsFolder } from './path-input.ts';
import { findProject } from './run-command.ts';
import { cliAuthorOf } from './run-input.ts';
import { ask, askChange, succeed } from './studio-call.ts';
import { findWorkspace, studioWorkspaces } from './workspace-commands.ts';
import { waitForTurnId } from './wait.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { WaitSettings } from './wait.ts';
import type { JobState, LlmInstalled, LlmServerStatus, Project } from '@onart/contracts';

/** The note of an act that names what it touched: `none` when nothing was, else `<verb> a, b`. */
const listed = (names: readonly string[], none: string, verb: string): string =>
  names.length === 0 ? none : `${verb} ${names.join(', ')}`;

/** The states of a job that has not ended: `onart jobs --active`. Read off the contract, so a new state cannot be missed. */
const ACTIVE_STATES: readonly JobState[] = JOB_STATES.filter(
  (state) => !TERMINAL_JOB_STATES.includes(state),
);

/** What `onart project add` was given. */
export interface ProjectAddFlags {
  readonly slug: string;
  /** The output root as typed: any path form, translated here; absent, the studio makes it in the workspace's place. */
  readonly root?: string | undefined;
  readonly name?: string | undefined;
  readonly model?: string | undefined;
  /** The workspace to add the project to, by name; absent: the studio's first. */
  readonly workspace?: string | undefined;
}

/**
 * `onart project list`: every project of the studio, `{ projects }`, each with the name of its `workspace` beside the
 * `workspaceId`, and `folderMissing` when its folder is gone.
 */
export async function projectListCommand(ctx: StudioContext): Promise<CliOutcome> {
  const listed = ProjectSchema.extend({ folderMissing: ProjectEntrySchema.shape.folderMissing });
  const projects = await ask(ctx, 'projects.list', listed.array(), (client, options) =>
    client.projects.list(undefined, options),
  );
  const workspaces = await studioWorkspaces(ctx);
  const named = projects.map((project) => ({
    ...project,
    workspace: workspaces.find((one) => one.id === project.workspaceId)?.name,
  }));
  return succeed(
    { projects: named },
    named.map((project) => `${project.slug} (${project.workspace ?? '?'})`).join(', '),
  );
}

/**
 * `onart project show <slug>`: what a delete for good of the project would take, counted now (`projects.contents`): its active
 * `frames`, the `refs` (imported reference images) and the saved `texts` it owns; the trashed frames stay in the trash and are not
 * counted. A read; the answer carries the project's `id`, `slug` and `name`, the same counts the window's question names.
 */
export async function projectShowCommand(ctx: StudioContext, slug: string): Promise<CliOutcome> {
  const project = await findProject(ctx, slug);
  const contents = await ask(ctx, 'projects.contents', ProjectContentsSchema, (client, options) =>
    client.projects.contents({ id: project.id }, options),
  );
  return succeed(
    { id: project.id, slug: project.slug, name: project.name, ...contents },
    `project ${project.slug}: ${String(contents.frames)} frames, ${String(contents.refs)} references, ${String(contents.texts)} saved texts`,
  );
}

/**
 * `onart project add <slug> [--root <path>] [--name n] [--model id] [--workspace w]`: registers a project whose
 * frames go under `--root` (any path form; `projects.add` takes the Windows one), or, with no `--root`, under the
 * workspace's place (`<place>/<slug>`; `onart workspace list` gives its `folder` and `storageRoot`). The answer is the project and
 * `runModel`, the model a `onart run` on it takes with no `--model` (its own default, else the studio's).
 */
export async function projectAddCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  flags: ProjectAddFlags,
): Promise<CliOutcome> {
  const root = flags.root === undefined ? undefined : windowsFolder(io, flags.root, 'root');
  if (typeof root === 'object') {
    return root;
  }
  const workspace =
    flags.workspace === undefined ? undefined : await findWorkspace(ctx, flags.workspace);
  const input = parseInput(
    ProjectAddInputSchema,
    {
      slug: flags.slug,
      ...(workspace === undefined ? {} : { workspaceId: workspace.id }),
      ...(root === undefined ? {} : { outputRoot: root }),
      ...(flags.name === undefined ? {} : { name: flags.name }),
      ...(flags.model === undefined ? {} : { defaultModel: flags.model }),
    },
    'Invalid project',
  );
  if (isFailure(input)) {
    return input;
  }
  const project = await ask(ctx, 'projects.add', ProjectSchema, (client, options) =>
    client.projects.add(input, options),
  );
  return projectAdded(project, project.defaultModel ?? (await studioDefaultModel(ctx)));
}

/**
 * `onart project relocate <slug> <folder>`: points the project at the folder that now holds its files (any path form,
 * translated here); nothing moves on disk, the studio rewrites the project's rows and sidecars. The answer is
 * `{ project, frames, found, sidecars, failedSidecars }`: `found` of `frames` images were at the new place. The current
 * folder again only finishes the sidecars a first run could not write.
 */
export async function projectRelocateCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  slug: string,
  folder: string,
): Promise<CliOutcome> {
  const outputRoot = windowsFolder(io, folder, 'folder');
  if (typeof outputRoot !== 'string') {
    return outputRoot;
  }
  const project = await findProject(ctx, slug);
  const input = parseInput(
    ProjectRelocateInputSchema,
    { id: project.id, outputRoot },
    'Invalid folder',
  );
  if (isFailure(input)) {
    return input;
  }
  const result = await askChange(
    ctx,
    'projects.relocate',
    ProjectRelocatedSchema,
    (client, options) => client.projects.relocate(input, options),
  );
  return succeed(
    result,
    `project ${slug} relocated: ${String(result.found)} of ${String(result.frames)} frames found`,
  );
}

/**
 * `onart project delete <slug>`: sends the project to the trash: its frames enter the trash, the rest of it stays, and
 * `onart project undelete` brings it back. Deleting for good is the user's (the studio refuses an agent `purge`). The answer is
 * `{ id, slug, trashed }`: the project's id (what `undelete` takes) and the ids `onart frames restore` takes (a card by its main, at most 500 a call).
 */
export async function projectDeleteCommand(ctx: StudioContext, slug: string): Promise<CliOutcome> {
  const project = await findProject(ctx, slug);
  const deleted = await askChange(ctx, 'projects.delete', ProjectDeletedSchema, (client, options) =>
    client.projects.delete({ id: project.id, author: cliAuthorOf(undefined, ctx.author) }, options),
  );
  const trashed = deleted.trashed ?? [];
  return succeed(
    { id: deleted.id, slug, trashed },
    `project ${slug} is in the trash with ${String(trashed.length)} frame(s); "onart project undelete ${deleted.id}" brings it back, then "onart frames restore" its frames`,
  );
}

/**
 * `onart project undelete <project_id>`: brings back a project that `onart project delete` sent to the trash, under its slug (a free
 * one when another project took it) and under its name (the first free `name 2` … when another project has it now). Its frames stay in
 * the trash: `onart frames restore <ids>` returns them. The answer is the project.
 */
export async function projectUndeleteCommand(ctx: StudioContext, id: string): Promise<CliOutcome> {
  const parsed = ProjectIdSchema.safeParse(id);
  if (!parsed.success) {
    return invalidInput(
      `"${id}" is not a project id (prj_ and 10 characters; "onart project delete" printed it)`,
    );
  }
  const project = await askChange(ctx, 'projects.undelete', ProjectSchema, (client, options) =>
    client.projects.undelete({ id: parsed.data }, options),
  );
  return succeed(
    project,
    `project ${project.slug} is back as "${project.name}"; its frames are still in the trash`,
  );
}

/** The answer of `onart project add`: the project and `runModel`, with a stderr line saying where the model comes from. */
function projectAdded(project: Project, runModel: string | undefined): CliOutcome {
  const where = `project ${project.slug} added`;
  if (runModel === undefined) {
    return succeed(project, where);
  }
  const source = project.defaultModel === undefined ? " (the studio's default)" : '';
  return succeed({ ...project, runModel }, `${where}; a run takes model ${runModel}${source}`);
}

/** The studio's default model, or undefined when it cannot be read: a project that was just added is not undone for it. */
async function studioDefaultModel(ctx: StudioContext): Promise<string | undefined> {
  try {
    return defaultModelOf(await studioModels(ctx))?.id;
  } catch (error) {
    if (error instanceof CliAbort) {
      return undefined;
    }
    throw error;
  }
}

/** What `onart jobs` was given. */
export interface JobsFlags {
  /** One job id: `jobs.get`. */
  readonly id?: string | undefined;
  readonly turn?: string | undefined;
  readonly thread?: string | undefined;
  readonly state?: readonly string[] | undefined;
  readonly active?: boolean | undefined;
  readonly limit?: number | undefined;
}

/**
 * `onart jobs [job_id] [--turn id] [--thread id] [--state s]… [--active] [--limit n]`: the jobs,
 * newest first, as `{ jobs }` (one id: that job alone).
 */
export async function jobsCommand(ctx: StudioContext, flags: JobsFlags): Promise<CliOutcome> {
  if (flags.id !== undefined) {
    const id = JobIdSchema.safeParse(flags.id);
    if (!id.success) {
      return invalidInput(`"${flags.id}" is not a job id (job_ and 10 characters)`);
    }
    const job = await ask(ctx, 'jobs.get', JobSchema, (client, options) =>
      client.jobs.get({ id: id.data }, options),
    );
    return succeed({ jobs: [job] }, `${job.id} ${job.state}`);
  }
  const states = flags.active === true ? ACTIVE_STATES : flags.state;
  const input = parseInput(
    JobsListInputSchema,
    {
      ...(flags.turn === undefined ? {} : { turnId: flags.turn }),
      ...(flags.thread === undefined ? {} : { threadId: flags.thread }),
      ...(states === undefined ? {} : { states }),
      ...(flags.limit === undefined ? {} : { limit: flags.limit }),
    },
    'Invalid filter',
  );
  if (isFailure(input)) {
    return input;
  }
  const jobs = await ask(ctx, 'jobs.list', JobSchema.array(), (client, options) =>
    client.jobs.list(input, options),
  );
  return succeed({ jobs }, `${String(jobs.length)} job(s)`);
}

/** `onart cancel <job_id | trn_id>`: cancels one job or every live job of a turn (`{ cancelled }`). */
export async function cancelCommand(ctx: StudioContext, target: string): Promise<CliOutcome> {
  const job = JobIdSchema.safeParse(target);
  const turn = TurnIdSchema.safeParse(target);
  const input = job.success ? { id: job.data } : turn.success ? { turnId: turn.data } : undefined;
  if (input === undefined) {
    return invalidInput(`"${target}" is neither a job id (job_…) nor a turn id (trn_…)`);
  }
  const result = await ask(ctx, 'jobs.cancel', CancelResultSchema, (client, options) =>
    client.jobs.cancel(input, options),
  );
  return succeed(
    result,
    listed(result.cancelled, 'nothing to cancel: the job(s) had finished', 'cancelled'),
  );
}

/** `onart skip <job_id>`: ends a running frame at the next step and finishes it from the steps done so far (`{ stepsDone, stepsTotal }`). */
export async function skipCommand(ctx: StudioContext, target: string): Promise<CliOutcome> {
  const job = JobIdSchema.safeParse(target);
  if (!job.success) {
    return invalidInput(`"${target}" is not a job id (job_…)`);
  }
  const result = await ask(ctx, 'jobs.skip', SkipResultSchema, (client, options) =>
    client.jobs.skip({ id: job.data }, options),
  );
  return succeed(
    result,
    `skipping: the frame finishes from ${String(result.stepsDone)} of ${String(result.stepsTotal)} steps`,
  );
}

/** `onart wait <trn_…> [--wait-timeout s]`: follows an earlier turn to its frames, like `run --wait`. */
export function waitCommand(
  ctx: StudioContext,
  turn: string,
  settings: WaitSettings,
): Promise<CliOutcome> {
  const turnId = TurnIdSchema.safeParse(turn);
  return turnId.success
    ? waitForTurnId(ctx, turnId.data, settings)
    : Promise.resolve(invalidInput(`"${turn}" is not a turn id (trn_ and 10 characters)`));
}

/**
 * `onart pause` / `onart resume`: pause interrupts the running job (it waits first, its attempt not counted), holds the helper calls
 * (they wait, none fails), stops loads at their next part and holds the queue; resume releases it. Prints the queue status.
 */
export async function queueHoldCommand(
  ctx: StudioContext,
  action: 'pause' | 'resume',
): Promise<CliOutcome> {
  const status = await ask(ctx, `queue.${action}`, QueueStatusSchema, (client, options) =>
    client.queue[action](undefined, options),
  );
  return succeed(
    status,
    `queue ${status.paused ? 'paused' : 'running'}, ${String(status.queued)} queued`,
  );
}

/**
 * `onart free [--stop]`: unloads the models from VRAM (`{ freed }`); `--stop` also stops the
 * engine process (`{ stopped }`), so the next job starts it afresh. Refused (`CONFLICT`,
 * exit 1) while a job runs: `onart pause` first.
 */
export async function freeCommand(ctx: StudioContext, stop: boolean): Promise<CliOutcome> {
  if (stop) {
    // `askChange`: an engine takes about 21 s to stop, far over a read's bound of seconds
    const result = await askChange(
      ctx,
      'system.stopEngine',
      StopEngineResultSchema,
      (client, options) => client.system.stopEngine(undefined, options),
    );
    return succeed(result, listed(result.stopped, 'no engine was running', 'stopped'));
  }
  const result = await ask(ctx, 'system.free', FreeResultSchema, (client, options) =>
    client.system.free(undefined, options),
  );
  return succeed(result, listed(result.freed, 'no model was loaded', 'freed'));
}

/**
 * `onart start-engine`: starts the engine process with no job and loads no model (`system.startEngine`, the way back of
 * `onart free --stop`); it waits behind a running job. Prints `{ started }`.
 * @throws {CliAbort} when the studio refuses (`ENGINE_UNAVAILABLE` while the engine is not installed or is being installed).
 */
export async function startEngineCommand(ctx: StudioContext): Promise<CliOutcome> {
  // `askChange`: an engine takes far longer to come up than a read's bound of seconds, and the start may wait behind a job
  const result = await askChange(
    ctx,
    'system.startEngine',
    StartEngineResultSchema,
    (client, options) => client.system.startEngine(undefined, options),
  );
  return succeed(result, listed(result.started, 'no engine to start', 'started'));
}

/** What `onart loras` was given. */
export interface LorasFlags {
  readonly model?: string | undefined;
}

/**
 * `onart loras [--model <id>]`: the LoRA catalog, `{ loras }`. With a model the files are judged
 * against it and sorted compatible first (`compatibility`, `reason`); without one they all read
 * `unknown`. A file dropped into a LoRA folder shows up at once. `sha256` is null until the
 * studio has hashed the file.
 */
export async function lorasCommand(ctx: StudioContext, flags: LorasFlags): Promise<CliOutcome> {
  const model = flags.model === undefined ? undefined : ModelIdSchema.safeParse(flags.model);
  if (model?.success === false) {
    return invalidInput(`--model "${flags.model ?? ''}" is not a model id`, { model: flags.model });
  }
  const loras = await ask(ctx, 'loras.list', LoraEntrySchema.array(), (client, options) =>
    client.loras.list(model === undefined ? {} : { model: model.data }, options),
  );
  const fits = loras.filter((lora) => lora.compatibility === 'compatible').length;
  const unchecked = loras.length - fits;
  return succeed(
    { loras },
    model === undefined
      ? `${String(loras.length)} LoRA(s); pass --model <id> to see which fit`
      : `${String(loras.length)} LoRA(s), ${String(fits)} compatible with ${model.data}${unchecked === 0 ? '' : `, ${String(unchecked)} not confirmed to fit, usable with a warning`}`,
  );
}

/**
 * `onart loras recommended <name> [--model <id>]`: what an installed LoRA's own file and card recommend for drawing with it
 * (`loras.recommended`), `{ recommended }`: strength, steps, cfg, sampler, scheduler and size, each with its source and the line
 * that states it, and the trigger words. A value is there only when its source states it for drawing and the model takes it.
 * @throws {CliAbort} `NOT_FOUND` for a LoRA that is not installed.
 */
export async function loraRecommendedCommand(
  ctx: StudioContext,
  name: string,
  flags: LorasFlags,
): Promise<CliOutcome> {
  const wanted = ModelIdSchema.optional().safeParse(flags.model);
  if (!wanted.success) {
    return invalidInput(`--model "${flags.model ?? ''}" is not a model id`, { model: flags.model });
  }
  const model = wanted.data ?? defaultModelOf(await studioModels(ctx))?.id;
  if (model === undefined) {
    return invalidInput('The studio has no default model: pass --model <id>');
  }
  const recommended = await ask(
    ctx,
    'loras.recommended',
    LoraRecommendationSchema,
    (client, options) => client.loras.recommended({ model, name }, options),
  );
  const stated = ['strength', 'steps', 'cfg', 'sampler', 'scheduler', 'longSide'].filter(
    (key) => key in recommended,
  );
  return succeed(
    { recommended },
    stated.length === 0
      ? `${recommended.name} states no recommended settings`
      : `${recommended.name} recommends: ${stated.join(', ')}`,
  );
}

/** The words of one `llm.server` state for the human line. */
const STATE_WORDS: Readonly<Record<string, string>> = {
  stopped: 'asleep (the next call starts it)',
  waiting: 'waiting for the GPU',
  starting: 'starting',
  ready: 'ready',
  failed: 'failed to start',
  'no-model': 'no model picked',
  'no-engine': 'llama-server.exe is missing',
};

/** The human line of `onart llm`: the model and the state, or the external server. */
const llmNote = (server: LlmServerStatus, active: LlmInstalled | null, baseUrl: string): string => {
  const state = STATE_WORDS[server.state] ?? server.state;
  if (server.source === 'external') {
    return `the helper is an external server (${baseUrl}), ${state}`;
  }
  const model = active === null ? 'no model' : `${active.name} ${active.quant}`;
  return `${model}: ${state}${server.reason === undefined ? '' : ` (${server.reason})`}`;
};

/**
 * `onart llm`: where the helper's llama-server stands and which model is active, `{ server, active }`. `server` is
 * `llm.server` (source, state, model, device, port, why a start failed); `active` is the installed model
 * `llm.local.active` names, or null (nothing picked, the file is gone, or the source is an external server).
 */
export async function llmCommand(ctx: StudioContext): Promise<CliOutcome> {
  const server = await ask(ctx, 'llm.server', LlmServerStatusSchema, (client, options) =>
    client.llm.server(undefined, options),
  );
  const [installed, settings] = await Promise.all([
    ask(ctx, 'llm.installed', LlmInstalledListSchema, (client, options) =>
      client.llm.installed(undefined, options),
    ),
    ask(ctx, 'settings.get', SettingsGetResultSchema, (client, options) =>
      client.settings.get(undefined, options),
    ),
  ]);
  const activeId = server.source === 'studio' ? settings.llm.local?.active : undefined;
  const active = installed.models.find((model) => model.id === activeId) ?? null;
  return succeed({ server, active }, llmNote(server, active, settings.llm.baseUrl));
}

/**
 * `onart llm restart`: «Спробувати знову» — forgets a failed start and starts the studio's
 * llama-server afresh as a load of the memory (its row can be cancelled); prints `{ server }` as it stands, not yet `ready`. Refused
 * (exit 1, `CONFLICT`) while the helper is an external server. Agents never run it against the user's studio.
 */
export async function llmRestartCommand(ctx: StudioContext): Promise<CliOutcome> {
  const server = await ask(ctx, 'llm.restart', LlmServerStatusSchema, (client, options) =>
    client.llm.restart(undefined, options),
  );
  return succeed(
    { server },
    `restart queued, the server is ${STATE_WORDS[server.state] ?? server.state}`,
  );
}
