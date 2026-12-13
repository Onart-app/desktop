import { creditStateOf } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { creditWords, engineFlagsFailure, formatDuration } from '../../shared/lib/index.ts';

import type { EngineState, Job, JobState } from '@onart/contracts';

const words = () => w().web.entities.frame.job;

/** What taking one job off the queue is called: the queue's row, the job's tile and its menu, the history's work cell. */
export const cancelJobWord = (): string => words().cancel;

/** What ending a running frame early is called: the job's tile, the queue's row and the pending tile's menu. */
export const skipJobWord = (): string => words().skip;

const postprocessNames = (): Readonly<Record<string, string>> => ({
  'upscale-2048': words().procedure.upscale2048,
  upscale: words().procedure.upscale,
  cutout: words().procedure.cutout,
  restore: words().procedure.restore,
  whiten: words().procedure.whiten,
});

/** The name of a post-processing procedure by the job's `mode`, or undefined for a generation mode. */
export function postprocessName(mode: string): string | undefined {
  return postprocessNames()[mode];
}

/** The word of a failure beside a job: the queue's and the downloads' failed rows and a failed generation's notification say it. */
export const jobFailedWord = (): string => words().failed;

/** The word that names a procedure that runs a helper model in the row «<word> · <model>»: the upscales and the cut-out. */
const helperRowWords = (): Readonly<Record<string, string>> => ({
  'upscale-2048': words().procedure.upscale,
  upscale: words().procedure.upscale,
  cutout: words().procedure.cutout,
  restore: words().procedure.restore,
});

/**
 * What a job is called wherever it is listed (the queue's row, the finished list, a failure's notification): its procedure (with the
 * helper model it runs, «Збільшити · Remacri»), else the first prompt line of its turn, else its model's name (`modelName`).
 */
export function jobLine(
  job: Pick<Job, 'mode' | 'model' | 'helper'>,
  prompt: string | null,
  modelName: (id: string) => string,
): string {
  const procedure = postprocessName(job.mode);
  if (procedure !== undefined) {
    const word = helperRowWords()[job.mode];
    return job.helper !== undefined && word !== undefined ? `${word} · ${job.helper}` : procedure;
  }
  return prompt === null || prompt === '' ? modelName(job.model) : prompt;
}

/**
 * What a failed generation's notification says at rest: the failure's word, then what the job was (`jobLine`), then the cause when
 * the caller knows it in words (a fixed place that did not hold a model).
 */
export function failedJobLine(
  job: Pick<Job, 'mode' | 'model' | 'helper'>,
  prompt: string | null,
  modelName: (id: string) => string,
  cause: string | null = null,
): string {
  const line = `${jobFailedWord()}: ${jobLine(job, prompt, modelName)}`;
  return cause === null ? line : `${line} | ${cause}`;
}

/** What decides the word of a job: its state and whether the model it waits for is on its way into memory. */
export interface JobStanding {
  state: JobState;
  /**
   * The model a `waiting_model` job waits for is being loaded (`waitingFor.loading`). The word follows the job's own state, which
   * the studio owns: a job whose parts are still loading is not `running` there, so the SPA
   * does not read `memory.status` to second-guess it.
   */
  loading: boolean;
  /** A `waiting_gpu` job's room is one no wait will make (`waitingFor.room.note` `no-fit`): it says so in place of «чекає GPU». */
  noFit?: boolean | undefined;
  /** The mode of a procedure's job (an upscale, a cutout…): it says its own act while it runs, in place of «генерую». */
  procedure?: string | undefined;
}

/** What a running job says it does: its procedure's act («збільшую», «вирізаю фон»), else «генерую». */
function workingWord(procedure: string | undefined): string {
  const acting: Readonly<Record<string, string>> = {
    'upscale-2048': words().acting.upscale,
    upscale: words().acting.upscale,
    cutout: words().acting.cutout,
    restore: words().acting.restore,
    whiten: words().acting.whiten,
  };
  return (procedure === undefined ? undefined : acting[procedure]) ?? words().state.generating;
}

/** Whether a job waits for room no wait will make (`waitingFor.room.note` `no-fit`). */
export const waitsNoFit = (job: Pick<Job, 'waitingFor'>): boolean =>
  job.waitingFor?.kind === 'room' && job.waitingFor.room.note === 'no-fit';

/** What the word depends on besides the job. */
export interface JobWordContext {
  /** The queue is paused: the waiting jobs say «пауза», also the one a pause stopped and put back. */
  paused: boolean;
  /** The engine's state: a failure speaks for the job at the head. */
  engineState: EngineState | undefined;
  /**
   * The memory window's word for a part the job waits for whose load failed («не завантажилось», `failedWordOf`): a
   * `waiting_model` job that is not loading says it in place of «not in memory». Absent while none of its parts failed.
   */
  failure?: string | null | undefined;
}

/** The step the engine is on and how many there are, for «12 / 25»; null while it does not count steps. */
export interface JobCount {
  step: number;
  steps: number;
}

/** «12 / 25»: a count as the queue row and the history's work cell write it. */
export const countLabel = (count: JobCount): string =>
  `${String(count.step)} / ${String(count.steps)}`;

/** The count a job's progress stands for (the step capped at the steps), or null while it does not count steps. */
export function jobCount(job: Pick<Job, 'progress'>): JobCount | null {
  const step = job.progress?.step;
  const steps = job.progress?.steps;
  return step === undefined || steps === undefined ? null : { step: Math.min(step, steps), steps };
}

/** What a helper call (✦, «Промт із зображення») waits for while the queue is paused: the pause holds it and resume runs it; nothing failed. */
export const helperPausedWord = (): string => words().helperPaused;

/**
 * The one word for where a job stands on the pending tile (no percent): «у черзі», «чекає GPU» (waiting for the GPU),
 * «модель не в памʼяті» (a job whose model is not held; «модель завантажується» while its load is on the lane),
 * «пауза» (waiting while the queue is paused, also the job a pause stopped), «запуск»,
 * «чекає рушія» (the engine failed) and «генерую». A job the studio reports as running says «генерую», whatever the memory
 * window's row reads (the studio decides when a job runs, not the tile). The queue row says
 * «чекає модель» for a job whose model is not held (`jobStateLabel`). A model whose load failed is the exception to «not in
 * memory»: both say the memory window's word for it (`context.failure`).
 */
export function jobStateWord(standing: JobStanding, context: JobWordContext): string {
  if (standing.state === 'waiting_model') {
    return standing.loading
      ? words().state.modelLoading
      : (context.failure ?? words().state.modelNotInMemory);
  }
  const live = standing.state === 'running' || standing.state === 'starting';
  if (!live) {
    if (context.paused) {
      return words().state.paused;
    }
    if (standing.state !== 'waiting_gpu') {
      return words().state.queued;
    }
    return standing.noFit === true ? words().state.noFit : words().state.waitingGpu;
  }
  if (context.engineState === 'failed') {
    return words().state.waitingEngine;
  }
  return standing.state === 'starting' ? words().state.starting : workingWord(standing.procedure);
}

/**
 * The row's state line: the word, with the count while the engine counts steps («генерую 12 / 25»). A job whose model is
 * not held says «чекає модель» here (the tile says «модель не в памʼяті»); one whose load failed says the failure's word on both.
 */
export function jobStateLabel(job: Job, context: JobWordContext): string {
  const loading = job.waitingFor?.kind === 'model' && job.waitingFor.loading;
  if (job.state === 'waiting_model' && !loading) {
    return context.failure ?? words().state.waitingModel;
  }
  const procedure = job.sourceFrameId === undefined ? undefined : job.mode;
  const word = jobStateWord(
    { state: job.state, loading, noFit: waitsNoFit(job), procedure },
    context,
  );
  const count = jobCount(job);
  return word === workingWord(procedure) && count !== null ? `${word} ${countLabel(count)}` : word;
}

/** The short words of a failed job by the error code it ended with (the studio's own text is English and never shown). */
const jobFailureWords = (): Readonly<Record<string, string>> => ({
  ENGINE_UNAVAILABLE: words().failure.engineUnavailable,
  GPU_BUSY: words().failure.gpuBusy,
  MODEL_NOT_LOADED: words().failure.modelNotLoaded,
  UNSUPPORTED_BY_MODEL: words().failure.unsupportedByModel,
  CANCELLED: words().failure.cancelled,
});

/** The words of an engine failure by its kind (`details.kind`); a stalled one names its `minutes` (one when the studio did not say). */
const engineFailureWords = (minutes: unknown): Readonly<Record<string, string>> => ({
  oom: words().failure.outOfMemory,
  cuda: words().failure.cuda,
  stalled: words().failure.stalled(
    formatDuration((typeof minutes === 'number' ? minutes : 1) * 60),
  ),
});

/**
 * The words of a failure that has a table of its own: the extra flags a start refused (`ENGINE_UNAVAILABLE`), or a state of credit and
 * limits (the monthly limit, a missing key, the provider's credit or key), short as a row says it; null for any other.
 */
function specialFailure(error: NonNullable<Job['error']>): string | null {
  const flags = error.code === 'ENGINE_UNAVAILABLE' ? engineFlagsFailure(error.details) : null;
  const reason = error.details?.reason;
  const credit = creditStateOf(error.code, typeof reason === 'string' ? reason : undefined);
  return flags ?? (credit === undefined ? null : creditWords(credit).row);
}

/**
 * Why a failed job failed, in a few words: its error code (an engine failure by its kind), never the studio's English text. A job with
 * no error or a code with no word of its own says «збій».
 */
export function jobFailureWord(error: Job['error']): string {
  if (error === undefined) {
    return words().failure.failed;
  }
  const special = specialFailure(error);
  if (special !== null) {
    return special;
  }
  const kind = error.details?.kind;
  if (error.code === 'ENGINE_FAILED' && typeof kind === 'string') {
    return engineFailureWords(error.details?.minutes)[kind] ?? words().failure.engineFailed;
  }
  return (
    jobFailureWords()[error.code] ??
    (error.code === 'ENGINE_FAILED' ? words().failure.engineFailed : words().failure.failed)
  );
}
