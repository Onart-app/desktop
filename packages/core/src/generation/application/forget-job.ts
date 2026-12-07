import { engineInputsOf, isLocalPostProcess } from '@onart/contracts';

import { ACTIVE_JOB_STATES } from '../../queue/index.ts';
import { adapterOfJob } from './adapter-registry.ts';
import { postJobOf } from './post-job.ts';

import type { EngineRegistry } from '../../engines/index.ts';
import type { JobRecord, JobRepository } from '../../queue/index.ts';
import type { AdapterRegistry } from './ports.ts';
import type { Job, JobId, ProjectId } from '@onart/contracts';

/** What a forget reads: the jobs, and the engine behind each job's model. */
interface ForgetLookup {
  jobs: Pick<JobRepository, 'list' | 'findRecord'>;
  adapters: AdapterRegistry;
  engines: EngineRegistry;
}

/** What {@link forgetJob} needs. */
export interface ForgetJobDeps extends ForgetLookup {
  /** Whether a job of this project must leave no trace in its engine (the anonymous session's). */
  leavesNoTrace: (projectId: ProjectId) => boolean;
}

/** What {@link forgetProjectJobs} needs. */
export interface ForgetProjectJobsDeps extends ForgetLookup {
  /** Hears each job whose forget failed (the composition root logs it); the next job goes on all the same. */
  onFailed: (id: JobId, error: unknown) => void;
}

/** Whether the job is a local procedure's: it never reached an engine, so no engine has anything of it. */
const isLocalJob = ({ postprocess }: JobRecord): boolean =>
  postprocess !== undefined && isLocalPostProcess(postprocess.kind);

/** The names a job stages in its engine's input folder: its refs and init (an adapter's job), a post-process's source, or none (a local procedure). */
const stagedNames = (record: JobRecord): string[] => {
  if (isLocalJob(record)) {
    return [];
  }
  return record.postprocess === undefined
    ? engineInputsOf(record.resolved).map((input) => input.name)
    : [postJobOf(record.job.id, record.resolved, record.postprocess).input.name];
};

/** The names every job that has not ended and `counts` will stage: those stay in the input folder. */
const stagedByActive = (deps: ForgetLookup, counts: (job: Job) => boolean): ReadonlySet<string> => {
  const names = new Set<string>();
  for (const job of deps.jobs.list({ states: ACTIVE_JOB_STATES })) {
    const other = counts(job) ? deps.jobs.findRecord(job.id) : undefined;
    for (const name of other === undefined ? [] : stagedNames(other)) {
      names.add(name);
    }
  }
  return names;
};

/** Asks the job's engine to forget it, keeping the names in `kept`; an engine that keeps nothing is not asked. */
const forgetOnEngine = async (
  deps: ForgetLookup,
  record: JobRecord,
  kept: ReadonlySet<string>,
): Promise<void> => {
  const kind = adapterOfJob(deps.adapters, record)?.manifest.engine;
  const engine = kind === undefined ? undefined : deps.engines.get(kind)?.engine;
  if (engine?.forget === undefined || isLocalJob(record)) {
    return;
  }
  await engine.forget({
    jobId: record.job.id,
    inputs: stagedNames(record).filter((name) => !kept.has(name)),
  });
};

/**
 * Makes the engine forget an ended job of the anonymous session: its history entries, its files
 * left in the engine's folders, and its staged inputs except a name another live job stages (a queued normal job beside it
 * keeps its input). A job of a normal project, or one whose engine keeps nothing, is left as it is — except a remote model's
 * job, whatever its project: the picture its engine wrote and no frame took (a failed filing) is removed when the job ends.
 */
export const forgetJob = async (deps: ForgetJobDeps, record: JobRecord): Promise<void> => {
  const remote = adapterOfJob(deps.adapters, record)?.manifest.remote !== undefined;
  if (!remote && !deps.leavesNoTrace(record.job.projectId)) {
    return;
  }
  await forgetOnEngine(
    deps,
    record,
    stagedByActive(deps, (job) => job.id !== record.job.id),
  );
};

/**
 * Makes the engines forget every job of a project of the anonymous session, in any state. The purge
 * runs it once the project's jobs are stopped and before the project goes, so a job no finished run forgot leaves nothing
 * either: one cancelled while queued, one whose run outlived the stop's wait or the engine's interrupt. A crash takes the job
 * rows of a session in memory with it, so it reaches only what an older build's session left in `studio.db`.
 * A name an active job of another project stages stays, read again just before each job's forget: the purge runs off the GPU
 * lane, so a normal job may become active meanwhile. Every job is tried and each failure told (`onFailed`); then the first
 * one is thrown, so the purge keeps the job rows — the only record of what is left in the engine — and a later one retries.
 * @throws The first failed forget's error, once every job was tried.
 */
export const forgetProjectJobs = async (
  deps: ForgetProjectJobsDeps,
  projectId: ProjectId,
): Promise<void> => {
  const failures: unknown[] = [];
  for (const job of deps.jobs.list({ projectId })) {
    const record = deps.jobs.findRecord(job.id);
    if (record === undefined) {
      continue;
    }
    try {
      const kept = stagedByActive(deps, (other) => other.projectId !== projectId);
      await forgetOnEngine(deps, record, kept);
    } catch (error) {
      deps.onFailed(job.id, error);
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw failures[0];
  }
};
