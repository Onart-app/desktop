import { isRecord, TERMINAL_JOB_STATES } from '@onart/contracts';

import {
  clip,
  compact,
  fileOf,
  frameRow,
  gigabytes,
  namesOf,
  record,
  repeatFlag,
  rows,
  scrubbed,
  withoutPaths,
} from './answer-kit.ts';
import { LIBRARY_ANSWERS } from './answers-library.ts';
import { pathOf } from './help-render.ts';

import type { AnswerRun, Json, Shaper } from './answer-kit.ts';
import type { CliEnvironment } from './environment.ts';
import type { CliOutcome } from './studio-call.ts';
import type { Command } from 'commander';

const MAINTENANCE_CLIP = 200;

/** How many jobs wait, whatever they wait for: the lane, the GPU or a model. */
const waitingOf = (queue: Json): number =>
  [queue.queued, queue.waitingGpu, queue.waitingModel].reduce<number>(
    (sum, count) => sum + (typeof count === 'number' ? count : 0),
    0,
  );

const status: Shaper = (result) => {
  const engine = record(result.engine);
  const queue = record(result.queue);
  const gpu = record(result.gpu);
  const maintenance = result.maintenance;
  const waiting = waitingOf(queue);
  return compact({
    running: true,
    engine: engine.state,
    engineError: engine.state === 'ready' ? undefined : withoutPaths(engine.message),
    queue: { running: queue.running, queued: waiting, paused: queue.paused },
    gpu: { freeMb: gpu.freeMb, totalMb: gpu.totalMb },
    maintenance: isRecord(maintenance)
      ? (clip(maintenance.message, MAINTENANCE_CLIP) ?? true)
      : undefined,
  });
};

const memory: Shaper = (result, run) => {
  const gpu = record(result.gpu);
  const ram = record(result.ram);
  const parts = rows(result.parts)
    .filter((part) => run.opts.all === true || part.state !== 'absent')
    .map((part) =>
      compact({
        model:
          Array.isArray(part.models) && part.models.length > 0 ? part.models.join(',') : part.name,
        role: part.role,
        state: part.state,
        where: part.place ?? part.where,
        mb: part.vramMb ?? part.ramMb ?? part.sizeMb,
      }),
    );
  return compact(
    {
      gpu: {
        freeMb: gpu.freeMb,
        totalMb: gpu.totalMb,
        onartMb: gpu.onartMb,
        othersMb: gpu.othersMb,
      },
      ram: { freeMb: ram.freeMb, onartMb: ram.onartMb },
      parts,
    },
    ['parts'],
  );
};

const hardware: Shaper = (result) =>
  compact(
    {
      tier: result.tier,
      budgetMb: result.budgetMb,
      device: result.device,
      warnings: result.warnings,
      models: rows(result.models).map((one) => ({ model: one.model, fit: one.fit })),
    },
    ['models'],
  );

/** The catalog's next page as the command that reads it. */
const catalogNext = (next: unknown, run: AnswerRun): string | undefined =>
  typeof next === 'number'
    ? `onart models --catalog${repeatFlag('search', run.opts.search ?? run.opts.narrow)}${repeatFlag('provider', run.opts.provider)}${repeatFlag('cursor', next)}`
    : undefined;

/**
 * What a Hugging Face row says beside the others: its repo, how the studio reads it, the family and why it cannot run; nothing for any other
 * row. A repo whose file was installed is the model's own row, with no `hub` block: it keeps its repo (the card) and reads `installed`.
 */
const hubColumns = (item: Record<string, unknown>): Record<string, unknown> => {
  const hub = record(item.hub);
  if (Object.keys(hub).length > 0) {
    return { repo: hub.repo, state: hub.state, family: hub.family, why: clip(item.unbuilt, 120) };
  }
  return item.source === 'hub' && typeof item.card === 'string'
    ? { repo: item.card, state: 'installed' }
    : {};
};

const models: Shaper = (result, run) => {
  if (Array.isArray(result.items)) {
    return compact(
      {
        total: result.total,
        models: rows(result.items).map((item) => ({
          id: item.id,
          name: item.label,
          provider: item.provider,
          installed: item.installed,
          gb: gigabytes(item.bytes),
          ...hubColumns(item),
        })),
        next: catalogNext(result.next, run),
      },
      ['models'],
    );
  }
  if (!Array.isArray(result.models) || run.args.length > 0 || typeof run.opts.model === 'string') {
    return result;
  }
  return {
    models: rows(result.models).map((model) =>
      compact({
        id: model.id,
        name: model.name,
        default: model.default,
        fit: model.fit,
        modes: namesOf(model.modes),
        knobs: namesOf(model.knobs),
      }),
    ),
  };
};

const projects: Shaper = (result) => ({
  projects: rows(result.projects).map((project) =>
    compact({ slug: project.slug, name: project.name, workspace: project.workspace }),
  ),
});

/** The warnings of a run, with no folder of this PC in them. */
const warningsOf = (warnings: unknown): unknown =>
  Array.isArray(warnings) ? warnings.map(withoutPaths) : undefined;

/** `run`, `wait` and `pp`: the frames of a finished turn, or the count of the jobs of a queued one. */
const turn: Shaper = (result, run) => {
  if (Array.isArray(result.frames)) {
    return compact(
      {
        turnId: result.turnId,
        warnings: warningsOf(result.warnings),
        frames: rows(result.frames).map((frame) => frameRow(frame, run.wsl)),
      },
      ['frames'],
    );
  }
  if (Array.isArray(result.jobIds) && typeof result.turnId === 'string') {
    return compact({
      turnId: result.turnId,
      jobs: result.jobIds.length,
      warnings: warningsOf(result.warnings),
    });
  }
  return result;
};

/** Where a job stands as the long answer says it: the phase, the node's class and its step, so a load reads apart from sampling. */
const progressOf = (job: Record<string, unknown>): Json | undefined => {
  const { phase, nodeType, step, steps } = record(job.progress);
  return compact({ phase, nodeType, step, steps });
};

const ERROR_CLIP = 160;

/** The jobs a list answers with unless `--limit` or an id says otherwise. */
const JOBS_SHOWN = 20;

/** Jobs that have not ended come before the ones that have; each group keeps its order (newest first). */
const activeFirst = (listed: readonly Json[]): Json[] => {
  const ended = (job: Json): boolean => TERMINAL_JOB_STATES.some((state) => state === job.state);
  return [...listed.filter((job) => !ended(job)), ...listed.filter(ended)];
};

const jobRow = (job: Json): Json => {
  const error = record(job.error);
  return compact({
    id: job.id,
    state: job.state,
    model: job.model,
    progress: progressOf(job),
    error:
      typeof error.message === 'string'
        ? clip(withoutPaths(`${String(error.code)}: ${error.message}`), ERROR_CLIP)
        : undefined,
  });
};

const jobs: Shaper = (result, run) => {
  const listed = rows(result.jobs);
  const shown =
    run.args.length > 0 || run.opts.limit !== undefined
      ? listed
      : activeFirst(listed).slice(0, JOBS_SHOWN);
  return {
    jobs: shown.map(jobRow),
    ...(shown.length < listed.length && { cut: listed.length - shown.length }),
  };
};

/** `pause` and `resume`: whether the queue is held and what is in it. */
const hold: Shaper = (result) =>
  compact({
    paused: result.paused,
    running: result.running,
    queued: waitingOf(result),
  });

/** `sheet`: the one file, in the path form of this PC. */
const sheet: Shaper = (result, run) => ({ file: fileOf(result.path, run.wsl) });

const llm: Shaper = (result) => {
  const server = record(result.server);
  return compact({ state: server.state, model: server.model, device: server.device });
};

/** The default answers, by command path. A command absent here answers as it is. */
const ANSWERS: Readonly<Record<string, Shaper>> = {
  status,
  memory,
  hardware,
  models,
  'project.list': projects,
  run: turn,
  wait: turn,
  pp: turn,
  jobs,
  pause: hold,
  resume: hold,
  sheet,
  llm,
  ...LIBRARY_ANSWERS,
};

/**
 * The default answer of the command `run` describes: its result through the table, unless `--full`. A failure, a command with
 * no row and a result no row reads stay as they are.
 */
export function shapeAnswer(outcome: CliOutcome, run: AnswerRun): CliOutcome {
  const shaper = ANSWERS[run.path];
  if ('error' in outcome || shaper === undefined || !isRecord(outcome.result)) {
    return outcome;
  }
  return { ...outcome, result: shaper(outcome.result, run) as object };
}

/**
 * Gives `program` the global `--full` and returns the function that shapes each outcome the commands hand over: the short answer
 * of `ANSWERS` and a failure with no folder of the PC in its texts, or today's whole one with `--full`.
 */
export function answersOf(
  program: Command,
  io: Pick<CliEnvironment, 'env'>,
): (outcome: CliOutcome) => CliOutcome {
  program.option('--full', 'the whole answer');
  let run: AnswerRun | undefined;
  program.hook('preAction', (_root, action) => {
    run = {
      path: pathOf(action).join('.'),
      args: action.args,
      opts: action.opts(),
      wsl: io.env.WSL_DISTRO_NAME !== undefined,
    };
  });
  return (outcome) => {
    if (wantsFull(program)) {
      return outcome;
    }
    if ('error' in outcome) {
      return { ...outcome, error: scrubbed(outcome.error) };
    }
    return run === undefined ? outcome : shapeAnswer(outcome, run);
  };
}

/** Whether the run asked for today's whole answer (`--full`): a command that fetches more for the short one skips it then. */
export const wantsFull = (program: Command): boolean =>
  program.opts<{ full?: boolean }>().full === true;
