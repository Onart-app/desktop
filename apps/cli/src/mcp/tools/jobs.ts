import { JOB_STATES, JobIdSchema, TurnIdSchema } from '@onart/contracts';
import { z } from 'zod';

import { invalidInput } from '../../failure.ts';
import { cancelCommand, jobsCommand, skipCommand, waitCommand } from '../../manage-commands.ts';
import { shapeTurn } from '../result.ts';
import { checkFields, previewField, toolWait, WAIT_SECONDS, waitTimeoutField } from '../schemas.ts';
import { defineTool, onStudio } from '../tool-context.ts';

import type { CliOutcome } from '../../studio-call.ts';
import type { FieldRow } from '../schemas.ts';
import type { ToolContext } from '../tool-context.ts';

const ACTIONS = ['list', 'get', 'wait', 'cancel', 'skip'] as const;

/** The fields each action takes (a field outside its row is refused). */
export const JOBS_FIELDS: Readonly<Record<(typeof ACTIONS)[number], FieldRow>> = {
  list: { optional: ['turn', 'active', 'state', 'limit'] },
  get: { required: ['id'] },
  wait: { required: ['turn'], optional: ['wait_timeout_s', 'preview'] },
  cancel: { optional: ['id', 'turn'] },
  skip: { required: ['id'] },
};

const JobsInput = z.strictObject({
  action: z
    .enum(ACTIONS)
    .optional()
    .describe(
      'list (default): the jobs, newest first. get: one job. wait: follow a turn to its frames. cancel: stop one job or every live job of a turn. skip: finish one running frame from the steps done so far.',
    ),
  id: JobIdSchema.optional().describe(
    'A job id (job_…). For get and skip; for cancel, instead of turn.',
  ),
  turn: TurnIdSchema.optional().describe(
    'A turn id (trn_…). For wait; for list, only that turn; for cancel, every live job of it, instead of id.',
  ),
  active: z.boolean().optional().describe('With list: only jobs that have not ended.'),
  state: z.enum(JOB_STATES).optional().describe('With list: only jobs in this state.'),
  limit: z.int().min(1).max(500).optional().describe('With list: the most jobs to return.'),
  wait_timeout_s: waitTimeoutField(WAIT_SECONDS),
  preview: previewField(),
});

/** `jobs`: `onart jobs`, `onart wait`, `onart cancel`, `onart skip`. */
export async function runJobs(
  input: z.infer<typeof JobsInput>,
  tool: ToolContext,
): Promise<CliOutcome> {
  const action = input.action ?? 'list';
  const refused = checkFields('jobs', action, input, JOBS_FIELDS);
  if (refused !== undefined) {
    return refused;
  }
  switch (action) {
    case 'list':
      return onStudio(tool, (ctx) =>
        jobsCommand(ctx, {
          turn: input.turn,
          active: input.active,
          state: input.state === undefined ? undefined : [input.state],
          limit: input.limit,
        }),
      );
    case 'get':
      return onStudio(tool, (ctx) => jobsCommand(ctx, { id: input.id }));
    case 'wait': {
      const settings = toolWait(input.wait_timeout_s, tool.io);
      const outcome = await onStudio(tool, (ctx) => waitCommand(ctx, input.turn ?? '', settings));
      return shapeTurn(outcome);
    }
    case 'cancel': {
      if ((input.id === undefined) === (input.turn === undefined)) {
        return invalidInput(
          'jobs cancel takes exactly one of "id" (one job) or "turn" (every live job of it)',
        );
      }
      const target = input.id ?? input.turn ?? '';
      return onStudio(tool, (ctx) => cancelCommand(ctx, target));
    }
    case 'skip':
      return onStudio(tool, (ctx) => skipCommand(ctx, input.id ?? ''));
  }
}

/** The `jobs` tool. */
export const jobsTool = defineTool({
  name: 'jobs',
  title: 'Onart jobs',
  description:
    'List, inspect, wait for, skip or cancel generation jobs. wait resumes a turn whose generate call ran out of time: never submit the same request again. cancel stops GPU work: only for your own mistakes, and ask the user before touching jobs you did not start. skip keeps the frame, finished from the steps done: a refusal says why.',
  input: JobsInput,
  annotations: {
    title: 'Onart jobs',
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  run: runJobs,
});
