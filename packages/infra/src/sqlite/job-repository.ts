import {
  AppError,
  CardIdSchema,
  FrameIdSchema,
  JobSchema,
  JobSettledSchema,
  jobReads,
  PostProcessWorkSchema,
  promptLine,
  readStored,
  ResolvedJobSchema,
} from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';
import { makeWhere } from './where.ts';
import { andWorkspace } from './workspace-filter.ts';

import type { Job } from '@onart/contracts';
import type { JobFilter, JobRecord, JobRepository } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const JobRowSchema = z.object({
  id: z.string(),
  turn_id: z.string(),
  project_id: z.string(),
  thread_id: z.string(),
  author: z.string(),
  model: z.string(),
  mode: z.string(),
  seed: z.number(),
  state: z.string(),
  priority: z.number(),
  attempts: z.number(),
  progress: z.string().nullable(),
  error: z.string().nullable(),
  frame_id: z.string().nullable(),
  key: z.string(),
  resolved: z.string(),
  warnings: z.string(),
  postprocess: z.string().nullable(),
  estimate: z.number().nullable(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
});
type JobRow = z.infer<typeof JobRowSchema>;

const COLUMNS =
  'id, turn_id, project_id, thread_id, author, model, mode, seed, state, priority, attempts, progress, error, frame_id, key, resolved, warnings, postprocess, estimate, created_at, started_at, finished_at';

const json = (text: string | null): unknown => (text === null ? undefined : JSON.parse(text));

/** The prompt line of a row's resolved parameters (`Job.prompt`); undefined when the prompt is blank or unreadable. */
const promptOf = (resolved: string): string | undefined => {
  const parsed: unknown = JSON.parse(resolved);
  const prompt =
    typeof parsed === 'object' && parsed !== null && 'prompt' in parsed ? parsed.prompt : undefined;
  const line = typeof prompt === 'string' ? promptLine(prompt) : '';
  return line === '' ? undefined : line;
};

/** The parameters core settled for a row (`Job.settled`): its resolved parameters' size, steps, strength and LoRAs; undefined when unreadable. */
const settledOf = (resolved: string): unknown => {
  const parsed = JobSettledSchema.safeParse(JSON.parse(resolved));
  return parsed.success ? parsed.data : undefined;
};

/** The card whose version a row's job makes (`Job.cardId`): the `cardId` of its resolved parameters; undefined for a job that makes a card of its own. */
const cardOf = (resolved: string): string | undefined => {
  const parsed: unknown = JSON.parse(resolved);
  const card =
    typeof parsed === 'object' && parsed !== null && 'cardId' in parsed ? parsed.cardId : undefined;
  const checked = CardIdSchema.safeParse(card);
  return checked.success ? checked.data : undefined;
};

/** Whether a row's job fills the card its request founded (`Job.batch`): the `batch` of its resolved parameters. */
const batchOf = (resolved: string): true | undefined => {
  const parsed: unknown = JSON.parse(resolved);
  return typeof parsed === 'object' && parsed !== null && 'batch' in parsed && parsed.batch === true
    ? true
    : undefined;
};

/** The source frame of a post-processing row (`Job.sourceFrameId`): the `ref` of the work it stores; undefined for a generation row. */
const sourceOf = (postprocess: string | null): string | undefined => {
  if (postprocess === null) {
    return undefined;
  }
  const ref = PostProcessWorkSchema.parse(JSON.parse(postprocess)).source.ref;
  return FrameIdSchema.safeParse(ref).success ? ref : undefined;
};

/** The name of the helper model a post-processing row runs (`Job.helper`): the one its stored work names; undefined for any other row. */
const helperOf = (postprocess: string | null): string | undefined =>
  postprocess === null
    ? undefined
    : PostProcessWorkSchema.parse(JSON.parse(postprocess)).helper?.name;

/** The inputs of a row's resolved parameters that name a picture: all `jobReads` looks at. */
const InputsSchema = ResolvedJobSchema.pick({ refs: true, init: true, mask: true, images: true });

/** The frames a row's job reads (`Job.reads`); undefined when it reads none or its parameters cannot be read. */
const readsOf = (resolved: string, postprocess: string | null): string[] | undefined => {
  const inputs = InputsSchema.safeParse(JSON.parse(resolved));
  if (!inputs.success) {
    return undefined;
  }
  const source =
    postprocess === null ? undefined : PostProcessWorkSchema.parse(JSON.parse(postprocess)).source;
  const reads = jobReads(inputs.data, source);
  return reads.length === 0 ? undefined : reads;
};

const jobOf = (row: JobRow): Job =>
  JobSchema.parse({
    id: row.id,
    turnId: row.turn_id,
    projectId: row.project_id,
    threadId: row.thread_id,
    author: row.author,
    model: row.model,
    mode: row.mode,
    seed: row.seed,
    state: row.state,
    priority: row.priority,
    attempts: row.attempts,
    progress: json(row.progress),
    error: json(row.error),
    frameId: row.frame_id ?? undefined,
    prompt: promptOf(row.resolved),
    settled: settledOf(row.resolved),
    sourceFrameId: sourceOf(row.postprocess),
    helper: helperOf(row.postprocess),
    reads: readsOf(row.resolved, row.postprocess),
    cardId: cardOf(row.resolved),
    batch: batchOf(row.resolved),
    estimate: row.estimate ?? undefined,
    createdAt: row.created_at,
    startedAt: row.started_at ?? undefined,
    finishedAt: row.finished_at ?? undefined,
  });

const toRecord = (raw: unknown): JobRecord => {
  const row = JobRowSchema.parse(raw);
  return {
    job: jobOf(row),
    resolved: readStored(ResolvedJobSchema, JSON.parse(row.resolved)),
    key: row.key,
    warnings: z.array(z.string()).parse(JSON.parse(row.warnings)),
    ...(row.postprocess === null
      ? {}
      : { postprocess: PostProcessWorkSchema.parse(JSON.parse(row.postprocess)) }),
  };
};

const toJob = (raw: unknown): Job => jobOf(JobRowSchema.parse(raw));

/**
 * core's `JobRepository` over the `jobs` table (migrations 003, 004). Every job it reads carries `prompt`, the line of
 * its resolved prompt that names its turn in the queue, and `settled`, the parameters core settled for it.
 */
export const makeSqliteJobs = (db: DatabaseSync): JobRepository => {
  const byId = db.prepare(`SELECT ${COLUMNS} FROM jobs WHERE id = ?`);
  const insert = db.prepare(
    `INSERT INTO jobs (${COLUMNS}) VALUES (:id, :turnId, :projectId, :threadId, :author, :model, :mode, :seed, :state, :priority, :attempts, :progress, :error, :frameId, :key, :resolved, :warnings, :postprocess, :estimate, :createdAt, :startedAt, :finishedAt)`,
  );
  const update = db.prepare(
    `UPDATE jobs SET state = :state, attempts = :attempts, progress = :progress, error = :error,
       frame_id = :frameId, started_at = :startedAt, finished_at = :finishedAt WHERE id = :id`,
  );
  const join = db.prepare(
    `UPDATE jobs SET resolved = json_set(resolved, '$.cardId', :cardId, '$.batch', json('true'))
       WHERE id = :id AND state = 'queued'`,
  );
  return {
    insert: ({ job, resolved, key, warnings, postprocess }) => {
      writeOrThrow(
        () => {
          insert.run({
            id: job.id,
            turnId: job.turnId,
            projectId: job.projectId,
            threadId: job.threadId,
            author: job.author,
            model: job.model,
            mode: job.mode,
            seed: job.seed,
            state: job.state,
            priority: job.priority,
            attempts: job.attempts,
            progress: job.progress === undefined ? null : JSON.stringify(job.progress),
            error: job.error === undefined ? null : JSON.stringify(job.error),
            frameId: job.frameId ?? null,
            key,
            resolved: JSON.stringify(resolved),
            warnings: JSON.stringify(warnings),
            postprocess: postprocess === undefined ? null : JSON.stringify(postprocess),
            estimate: job.estimate ?? null,
            createdAt: job.createdAt,
            startedAt: job.startedAt ?? null,
            finishedAt: job.finishedAt ?? null,
          });
        },
        `Job ${job.id} already exists`,
        { id: job.id },
      );
    },
    update: (job) => {
      const { changes } = update.run({
        id: job.id,
        state: job.state,
        attempts: job.attempts,
        progress: job.progress === undefined ? null : JSON.stringify(job.progress),
        error: job.error === undefined ? null : JSON.stringify(job.error),
        frameId: job.frameId ?? null,
        startedAt: job.startedAt ?? null,
        finishedAt: job.finishedAt ?? null,
      });
      if (changes === 0) {
        throw new AppError('NOT_FOUND', `No job ${job.id}`, { details: { id: job.id } });
      }
    },
    joinCard: (id, cardId) => {
      join.run({ id, cardId });
    },
    findById: (id) => {
      const row = byId.get(id);
      return row === undefined ? undefined : toJob(row);
    },
    findRecord: (id) => {
      const row = byId.get(id);
      return row === undefined ? undefined : toRecord(row);
    },
    list: (filter) => listJobs(db, filter),
  };
};

const listJobs = (db: DatabaseSync, filter: JobFilter): Job[] => {
  const where = makeWhere();
  where.eq('author', filter.author);
  where.eq('project_id', filter.projectId);
  andWorkspace(where, 'project_id', filter);
  where.eq('thread_id', filter.threadId);
  where.eq('turn_id', filter.turnId);
  if (filter.kind === 'generate') {
    where.and('postprocess IS NULL');
  }
  if (filter.states !== undefined) {
    where.and(`state IN (${filter.states.map(() => '?').join(', ')})`, ...filter.states);
  }
  const sql = `SELECT ${COLUMNS} FROM jobs ${where.sql()} ORDER BY rowid DESC LIMIT ?`;
  return db
    .prepare(sql)
    .all(...where.bind(filter.limit ?? -1))
    .map(toJob);
};
