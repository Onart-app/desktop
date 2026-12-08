import { z } from 'zod';

import { ErrorPayloadSchema } from './errors.ts';
import {
  CardIdSchema,
  FrameIdSchema,
  JobIdSchema,
  LlmTaskIdSchema,
  ProjectIdSchema,
  ThreadIdSchema,
  TimestampSchema,
  TurnIdSchema,
} from './ids.ts';
import { ModeNameSchema, ModelIdSchema } from './manifest.ts';
import { MemoryPartKeySchema, RoomSchema } from './memory.ts';
import { AuthorSchema, SeedSchema } from './request.ts';
import { JobSettledSchema } from './job-settled.ts';

/**
 * Job states: `queued → waiting_gpu → starting → running → done | failed |
 * cancelled`, or `cached` at submit time when an active frame has the same key. `waiting_model` is a job
 * whose model parts are not in memory: it waits for a load (or a room) and is not terminal; it leaves for `queued`
 * when its parts are held, or for `cancelled`.
 */
export const JOB_STATES = [
  'queued',
  'waiting_gpu',
  'waiting_model',
  'starting',
  'running',
  'done',
  'failed',
  'cancelled',
  'cached',
] as const;

/** One job state. */
export const JobStateSchema = z.enum(JOB_STATES);
/** One job state. */
export type JobState = z.infer<typeof JobStateSchema>;

/** States a job never leaves. */
export const TERMINAL_JOB_STATES: readonly JobState[] = ['done', 'failed', 'cancelled', 'cached'];

/**
 * Where a job stands inside the engine, as core's `EngineProgress` reports it. `queued`: the
 * engine accepted it; `loading`: a model loader node runs; `running`: any other node, with
 * `step` / `steps` when that node counts them (sampler or tile steps).
 */
export const JobProgressSchema = z.object({
  phase: z.enum(['queued', 'loading', 'running']),
  /** The graph node that runs, e.g. `"3"`. */
  node: z.string().min(1).optional(),
  /** Its class, e.g. `KSampler`, `UNETLoader`. */
  nodeType: z.string().min(1).optional(),
  step: z.int().nonnegative().optional(),
  steps: z.int().positive().optional(),
  /**
   * The revision of the job's live preview: set while the studio holds a preview
   * of the step in progress; the picture is `GET /jobs/<id>/preview?rev=<n>`. Never the bytes.
   */
  preview: z.int().positive().optional(),
  /**
   * The provider's id for the call of a remote model, once it answered the submit: the job's record keeps it, so a restart that cuts
   * the call off still names it (`PROVIDER_FAILED` `interrupted`) and the charge can be found at the provider.
   */
  requestId: z.string().min(1).max(200).optional(),
  /**
   * True while the running job's graph carries the node that lets its sampler stop at a step boundary and the sampler can
   * stop (`jobs.skip`): a view draws the skip button only then, and only while `1 <= step <= steps - 2`.
   */
  skippable: z.boolean().optional(),
});
/** Where a job stands inside the engine. */
export type JobProgress = z.infer<typeof JobProgressSchema>;

/**
 * Why a job waits. `model` is set while the job is `waiting_model`: it names the parts it needs that are not
 * held (`auto`: a load is on its way without a click: its type is «Автоматично», the job may be reloaded and the room did not
 * refuse it — false after an engine exit or a failed automatic load; `loading`: a load of those keys is on
 * the lane now, so a tile says «модель завантажується» rather than «модель не в памʼяті»). `room` is set while the job is
 * `waiting_gpu` although its parts are held: the working room (`activationMb` beside a largest part already on the card, else
 * `max(minFreeVramMb, activationMb)`) is short, and the room names its holders (`others` / `llm` / `ours`) and the numbers;
 * `room.note` `no-fit` says no wait will make it.
 */
export const JobWaitingForSchema = z.union([
  z.object({
    kind: z.literal('model'),
    keys: z.array(MemoryPartKeySchema),
    auto: z.boolean(),
    loading: z.boolean(),
  }),
  z.object({ kind: z.literal('room'), room: RoomSchema }),
]);
/** Why a job waits for a model. */
export type JobWaitingFor = z.infer<typeof JobWaitingForSchema>;

/** One unit of GPU or CPU work: one seed of a turn. */
export const JobSchema = z.object({
  id: JobIdSchema,
  turnId: TurnIdSchema,
  projectId: ProjectIdSchema,
  threadId: ThreadIdSchema,
  author: AuthorSchema,
  model: ModelIdSchema,
  mode: ModeNameSchema,
  seed: SeedSchema,
  state: JobStateSchema,
  /** Higher runs first: user 10, agent 5 by default. */
  priority: z.int(),
  attempts: z.int().nonnegative(),
  progress: JobProgressSchema.optional(),
  /**
   * Set while `waiting_model` (`model`) or while a held job waits `waiting_gpu` for room (`room`): what the job
   * waits for. Absent in every other state.
   */
  waitingFor: JobWaitingForSchema.optional(),
  /** Set when `failed`: a code and one human line. */
  error: ErrorPayloadSchema.optional(),
  /** Set when `done` or `cached`. */
  frameId: FrameIdSchema.optional(),
  /**
   * The words that name the job's turn: the first line of its prompt, cut at a word to 60 characters (`promptLine`).
   * Set by the studio on every job it reads from storage, so a queue row names its turn without a lookup; absent
   * for a job whose prompt is blank.
   */
  prompt: z.string().max(60).optional(),
  /**
   * The parameters core settled for the job (`JobSettled`). Set by the studio on every job it reads from storage, like
   * `prompt`; absent for a row whose stored parameters cannot be read. A post-processing job carries its procedure's
   * target size here, with the steps and strength of a stub.
   */
  settled: JobSettledSchema.optional(),
  /**
   * The frame a post-processing job works on (`postprocess.run`'s `frameId`): the queue row shows its thumbnail. Absent for a
   * generation job.
   */
  sourceFrameId: FrameIdSchema.optional(),
  /**
   * The name of the helper model a post-processing job runs (the upscaler or the cut-out of the pick, fixed at submit): the queue row
   * reads «Збільшити · <name>» and prints no model. Set by the studio on every job it reads from storage, from the job's stored work;
   * absent for a generation job, a local procedure and a job from before the pick.
   */
  helper: z.string().min(1).optional(),
  /**
   * The frames the job reads while it has not ended: a ref, the init image, the mask or a procedure's source (`jobReads`). The
   * studio refuses to trash, move or delete such a frame (`CONFLICT`, reason `in-use`), so a window that knows them first offers no
   * such act. Set by the studio on every job it reads from storage, like `settled`; absent when the job reads none.
   */
  reads: z.array(FrameIdSchema).optional(),
  /**
   * The card whose new version the job makes (`asVersion`, every post-processing job), or the card its request founded
   * (`batch`): its frame lands in that card, and the gallery shows the work on the card's own tile. Set by the studio on every
   * job it reads from storage, from the job's resolved parameters; absent for a job that makes a card of its own.
   */
  cardId: CardIdSchema.optional(),
  /**
   * Whether the job fills the card its request founded (a request of several seeds with no base): the gallery draws that card
   * in the making until its main stands, and the viewer opens it by its card id. Set by the studio on every job it reads from
   * storage, from the job's resolved parameters; absent on every other job.
   */
  batch: z.literal(true).optional(),
  /**
   * What the job's frame is estimated to cost, held from its submit: set on a job of a remote model whose price was known then (the
   * price times the frame's units, in the spend currency); absent for a local job and for one submitted while the price was unknown.
   * The queue row and the spend check read it, nothing computes it again.
   */
  estimate: z.number().nonnegative().optional(),
  createdAt: TimestampSchema,
  startedAt: TimestampSchema.optional(),
  finishedAt: TimestampSchema.optional(),
});
/** One unit of GPU or CPU work. */
export type Job = z.infer<typeof JobSchema>;

/** The longest `Job.prompt`. */
const PROMPT_LINE_MAX = 60;

/**
 * The words that name a turn in the queue: the first non-empty line of `text`, whitespace collapsed, cut to 60
 * characters at a word boundary with a «…». Empty for a blank text (then `Job.prompt` is left out).
 */
export const promptLine = (text: string | undefined): string => {
  const line = (text ?? '').split('\n').find((item) => item.trim() !== '') ?? '';
  const flat = line.trim().replaceAll(/\s+/g, ' ');
  if (flat.length <= PROMPT_LINE_MAX) {
    return flat;
  }
  const cut = flat.slice(0, PROMPT_LINE_MAX - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > PROMPT_LINE_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

/**
 * What a task of the LLM on the GPU lane is for: the prompt helper (✦), «Промт із зображення», or `load`, the user's change
 * of the studio-run model (pick, device, context, a retry) that starts llama-server inside a lease of its own.
 * A `load` task is cancellable: the runtime kills the half-started server and keeps its record. A pause takes the helper's start
 * off (not its upkeep: new flags, a build switched in); it holds a `prompt` or `describe` call back (`waiting`) and runs it again
 * on resume.
 */
export const LLM_TASK_KINDS = ['prompt', 'describe', 'load'] as const;

/**
 * Where an LLM task stands on the GPU lane: `waiting` for the running frame, `running` its
 * HTTP call, `releasing` the cool-down after the answer while the LLM server gives its VRAM back.
 */
export const LLM_TASK_STATES = ['waiting', 'running', 'releasing'] as const;

/**
 * One call to the local LLM that holds or waits for the GPU lane. The call does not stream,
 * so there is no progress: the client shows the seconds since `startedAt`.
 */
export const LlmTaskSchema = z.object({
  id: LlmTaskIdSchema,
  kind: z.enum(LLM_TASK_KINDS),
  state: z.enum(LLM_TASK_STATES),
  /**
   * What the call is, in a word: its kind (`prompt`, `describe`), never a line of the prompt, so no
   * event, status or log carries what the user wrote; the window that asked shows its own text by `id`. A `load` is named by
   * the model it loads. At most 60 characters.
   */
  label: z.string().max(60),
  /** Who asked: the user's SPA (`x-onart-client: web`) or an agent (CLI, REST, MCP). */
  author: z.enum(['user', 'agent']),
  /**
   * The project the call works for: it decides the call's side, a call of the anonymous session's project is
   * the session's; absent for a call made outside a project (a load), which is the normal side's.
   */
  projectId: ProjectIdSchema.optional(),
  createdAt: TimestampSchema,
  /** Set once the task holds the lane (`running`, `releasing`). */
  startedAt: TimestampSchema.optional(),
});
/** One call to the local LLM on the GPU lane. */
export type LlmTask = z.infer<typeof LlmTaskSchema>;

/**
 * The progress of the whole queue's spell: a spell begins when a job is enqueued while none is live and ends
 * when none is live again. `total` counts the frames of the spell; `done`, `failed` and `cancelled` the frames that ended
 * so far (the bar shows `(done + failed) / (total − cancelled)`). A retry is not counted twice; cached results never enter.
 */
export const QueueSpellSchema = z.object({
  startedAt: TimestampSchema,
  total: z.int().nonnegative(),
  done: z.int().nonnegative(),
  failed: z.int().nonnegative(),
  cancelled: z.int().nonnegative(),
});
/** The queue's spell. */
export type QueueSpell = z.infer<typeof QueueSpellSchema>;

/** The progress of one turn inside the queue's spell: the same counts as the spell, for one turn. */
export const QueueTurnProgressSchema = z.object({
  turnId: TurnIdSchema,
  total: z.int().nonnegative(),
  done: z.int().nonnegative(),
  failed: z.int().nonnegative(),
  cancelled: z.int().nonnegative(),
});
/** One turn's progress inside the queue's spell. */
export type QueueTurnProgress = z.infer<typeof QueueTurnProgressSchema>;

/**
 * One side's work as the other side sees it: an opaque row with no id, prompt, model, LoRA, frame, project or label.
 * `running` says a job or a helper call of that side holds the lane; `progress` is the running job's fraction (`null` for a
 * helper call or when none runs); `waiting` counts its jobs queued or waiting for the GPU or a model; `helper` its helper
 * calls waiting or running; `items` is every item it holds, the running job included (the one number the opaque row draws); `spell` is its share of the queue's progress, with no start time.
 */
export const SideWorkSchema = z.object({
  running: z.boolean(),
  progress: z.number().min(0).max(1).nullable(),
  waiting: z.int().nonnegative(),
  helper: z.int().nonnegative(),
  items: z.int().nonnegative(),
  spell: QueueSpellSchema.omit({ startedAt: true }).nullable(),
});
/** One side's work as the other side sees it. */
export type SideWork = z.infer<typeof SideWorkSchema>;

/**
 * The queue at a glance. `llm` lists the calls to the local LLM, the one that holds the lane first
 * (`running` or `releasing`), then the waiting ones in arrival order; the scheduler runs them before the
 * queued frames. A status without `llm` (an older studio) reads as none.

 * `loaded` and `warming` are the scheduler's old picture of memory. The studio now derives them from the
 * residency of the model parts (`memory.status`): `loaded` the models whose parts are all held, `warming` a model with a
 * part being loaded. Read `memory.status` for the truth; both stay for older clients, and a window's view of the queue
 * leaves them empty, since a model's name would tell which side used it.

 * `waitingModel` counts the jobs in `waiting_model`. `spell` and `turns` are the progress of the
 * whole queue: `null` and `[]` when no spell is running, and for an older studio.

 * Every other field is the asking side's own work; `other` is the other side's as one opaque row, `null` when that
 * side has no work and always for an agent. A raw status of the scheduler (not yet seen from a side) has no `other`.
 */
export const QueueStatusSchema = z.object({
  paused: z.boolean(),
  running: JobIdSchema.nullable(),
  queued: z.int().nonnegative(),
  waitingGpu: z.int().nonnegative(),
  waitingModel: z.int().nonnegative().default(0),
  llm: z.array(LlmTaskSchema).default([]),
  /** @deprecated Read `memory.status` (the parts whose state is `loaded`). Kept for older clients. */
  loaded: z.array(ModelIdSchema).default([]),
  /** @deprecated Read `memory.status` (a part whose state is `loading`). Kept for older clients. */
  warming: ModelIdSchema.nullable().default(null),
  spell: QueueSpellSchema.nullable().default(null),
  turns: z.array(QueueTurnProgressSchema).max(50).default([]),
  other: SideWorkSchema.nullable().optional(),
});
/** The queue at a glance. */
export type QueueStatus = z.infer<typeof QueueStatusSchema>;

/**
 * Whether the GPU lane has work: a job runs or waits, or a call to the local LLM holds it (waiting, running or still
 * giving its memory back). The one answer for "nothing may start": an engine install or sync, the data
 * folder's move, the gallery's move. A paused queue still counts: its jobs are not gone.
 */
export const queueHasWork = (queue: QueueStatus): boolean =>
  queue.running !== null ||
  queue.queued > 0 ||
  queue.waitingGpu > 0 ||
  queue.waitingModel > 0 ||
  queue.llm.length > 0 ||
  (queue.other ?? null) !== null;

/**
 * The frames a spell (or one of its turns) counts its bar and its «done / …» by: all of them but the cancelled ones, so a
 * queue cleared at 7 of 24 reads «7 / 7» and fills its bar.
 */
export const framesOf = (counts: Pick<QueueSpell, 'total' | 'cancelled'>): number =>
  Math.max(0, counts.total - counts.cancelled);

/** The share of a spell that is done (0..1): the frames that ended and the running frame's step, of {@link framesOf} the spell. */
export const spellFraction = (spell: QueueSpell, runningFraction: number): number => {
  const frames = framesOf(spell);
  if (frames <= 0) return 0;
  return Math.min(1, (spell.done + spell.failed + runningFraction) / frames);
};

/** The fraction a job's progress stands for (0..1), for a thin bar; null while it does not count steps. */
export const progressFraction = (job: Pick<Job, 'progress'>): number | null => {
  const step = job.progress?.step;
  const steps = job.progress?.steps;
  return step === undefined || steps === undefined ? null : Math.min(1, step / steps);
};

/** The most jobs one `jobs.list` call returns. */
const MAX_JOBS_PER_CALL = 500;

/** Input of `jobs.list`: filters, newest first. */
export const JobsListInputSchema = z.strictObject({
  threadId: ThreadIdSchema.optional(),
  turnId: TurnIdSchema.optional(),
  states: z.array(JobStateSchema).optional(),
  limit: z.int().positive().max(MAX_JOBS_PER_CALL).optional(),
});
