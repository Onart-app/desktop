import { SubmitResultSchema, TERMINAL_JOB_STATES } from '@onart/contracts';

import { waitFor } from '@onart/contracts/testing';

import { onSide } from './studio-world.ts';

import type { Client } from './studio-world.ts';
import type { AnonymousSession, ImageRef, Job } from '@onart/contracts';

/** A word that appears nowhere else: the prompt of the anonymous session's job and helper call. */
export const SESSION_MARKER = 'zzqxmarkerqxzz';

/** What a job of a test varies: the stub's pattern unless it names another model, mode or refs. */
export interface JobShape {
  readonly model?: string;
  readonly mode?: string;
  readonly refs?: ImageRef[];
}

/** The job of the stub (or `job`'s model) with `prompt` in `project`'s main thread, as the user submits it, run to its end. */
export const generateIn = async (
  client: Client,
  project: Pick<AnonymousSession, 'projectId'>,
  prompt: string,
  job: JobShape = {},
) => {
  const thread = await client.threads.ensure({ projectId: project.projectId, slug: 'main' });
  const { turnId } = SubmitResultSchema.parse(
    await client.generate.submit({
      projectId: project.projectId,
      threadId: thread.id,
      model: job.model ?? 'stub',
      mode: job.mode ?? 'pattern',
      prompt,
      profile: 'sketch',
      aspect: '1:1',
      seeds: [1],
      ...(job.refs === undefined ? {} : { refs: job.refs }),
    }),
  );
  // a window's list is its own side's: the turn is on one of the two, so the other answers none
  const jobsOf = async (): Promise<Job[]> => [
    ...(await onSide(client, 'normal').jobs.list({ turnId })),
    ...(await onSide(client, 'session').jobs.list({ turnId })),
  ];
  await waitFor(async () => {
    const jobs = await jobsOf();
    return jobs.length === 1 && jobs.every((one) => TERMINAL_JOB_STATES.includes(one.state));
  }, 'the job to end');
  return (await jobsOf())[0];
};
