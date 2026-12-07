import type { StudioQueries } from '../../shared/api/index.ts';
import type { Frame, Job } from '@onart/contracts';
import type { Query, QueryClient } from '@tanstack/vue-query';

/** The input of a cached `jobs.list` query that lists jobs by state (the queue's active jobs), or undefined for any other list. */
function stateFilterOf(query: Query): readonly Job['state'][] | undefined {
  const [, options] = query.queryKey as [unknown, { input?: { states?: Job['state'][] } }?];
  return options?.input?.states;
}

/** `jobs` with `job` in it when it belongs to the list (its place kept if it was there, else last, as the studio lists them), else without it. */
function withJob(jobs: Job[], job: Job, belongs: boolean): Job[] {
  const at = jobs.findIndex((item) => item.id === job.id);
  if (!belongs) {
    return at < 0 ? jobs : jobs.filter((_, index) => index !== at);
  }
  return at < 0 ? [...jobs, job] : jobs.map((item, index) => (index === at ? job : item));
}

/**
 * Whether `frame` is a seed of the request that founded its card: the job that made it (`Frame.jobId`) is among the cached active
 * jobs and fills a request's own card (`Job.batch`). The studio saves the frame before it ends the job, so the job is still listed
 * when `frame.created` arrives; with no such list cached the answer is no.
 */
export function isOwnSeed(queryClient: QueryClient, orpc: StudioQueries, frame: Frame): boolean {
  const jobId = 'jobId' in frame ? frame.jobId : undefined;
  if (jobId === undefined) {
    return false;
  }
  return queryClient
    .getQueryCache()
    .findAll({ queryKey: orpc.jobs.list.key({ type: 'query' }) })
    .some((query) =>
      (queryClient.getQueryData<Job[]>(query.queryKey) ?? []).some(
        (job) => job.id === jobId && job.batch === true,
      ),
    );
}

/**
 * Writes a job the studio announced (`job.updated`) into the cached `jobs.list` answers that list jobs by state: a job in one of the
 * states joins its list or takes its place there, one that left them goes. A job that moves from queued to running, a progress tick
 * (the engine reports many a second) and a burst of new jobs all cost no call: refetching the list per event exhausted the browser's
 * connections with a long queue. Returns false when no such list is cached, the caller then invalidates.
 */
export function patchJobs(queryClient: QueryClient, orpc: StudioQueries, job: Job): boolean {
  let patched = false;
  for (const query of queryClient
    .getQueryCache()
    .findAll({ queryKey: orpc.jobs.list.key({ type: 'query' }) })) {
    const states = stateFilterOf(query);
    if (states !== undefined && queryClient.getQueryData<Job[]>(query.queryKey) !== undefined) {
      queryClient.setQueryData<Job[]>(query.queryKey, (jobs) =>
        jobs === undefined ? undefined : withJob(jobs, job, states.includes(job.state)),
      );
      patched = true;
    }
  }
  return patched;
}
