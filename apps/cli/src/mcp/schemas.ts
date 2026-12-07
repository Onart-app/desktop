import { AssetIdSchema, FrameIdSchema, IfNotLoadedSchema } from '@onart/contracts';
import { z } from 'zod';

import { invalidInput } from '../failure.ts';
import { isAbsolutePath } from '../path-input.ts';
import { waitSettings } from '../wait.ts';

import type { CliEnvironment } from '../environment.ts';
import type { CliFailure } from '../failure.ts';
import type { WaitSettings } from '../wait.ts';

/** What a run-out wait returns for the tools that wait for jobs: the turn keeps going. */
const JOBS_RUN_OUT =
  'the call still succeeds with status "running" and the turn id: the jobs keep going';

/**
 * `wait_timeout_s`: how long a waiting call may take; `fallback` is its tool's default and `runOut`
 * says what the call returns when the wait runs out (it differs by tool).
 */
export const waitTimeoutField = (
  fallback: number,
  runOut: string = JOBS_RUN_OUT,
): z.ZodOptional<z.ZodInt> =>
  z
    .int()
    .min(1)
    .max(3600)
    .optional()
    .describe(
      `Seconds to wait (default ${String(fallback)}, at most 3600). When it runs out ${runOut}.`,
    );

/** The seconds a waiting call that submits or follows jobs may take when `wait_timeout_s` is not given. */
export const WAIT_SECONDS = 600;

/** The wait of a tool call: its `wait_timeout_s` (else `WAIT_SECONDS`), polled at the tool's rhythm. */
export const toolWait = (
  timeoutS: number | undefined,
  io: Pick<CliEnvironment, 'pollMs' | 'secondMs'>,
): WaitSettings => waitSettings(timeoutS ?? WAIT_SECONDS, io);

/** `preview`: look at the frames the call returns. */
export const previewField = (): z.ZodOptional<z.ZodBoolean> =>
  z
    .boolean()
    .optional()
    .describe(
      'true: also return up to 4 of the frames as images (768 px) to look at. Default false.',
    );

/**
 * The fields the tools that submit a turn (`generate`, `postprocess`) end with, after their own: `force`, `author`, `wait`,
 * `ifNotLoaded`, `wait_timeout_s` and `preview`. `help` words what differs: `force` (what a repeat does), `result` (what a
 * waiting call returns) and `ifNotLoaded` (which model is meant).
 */
export const turnTailFields = (help: { force: string; result: string; ifNotLoaded: string }) => ({
  force: z.boolean().optional().describe(help.force),
  author: z
    .string()
    .optional()
    .describe('agent:<your-project>; the default is your project folder.'),
  wait: z
    .boolean()
    .optional()
    .describe(`true (default): return ${help.result}. false: return the turn at once.`),
  ifNotLoaded: IfNotLoadedSchema.optional().describe(help.ifNotLoaded),
  wait_timeout_s: waitTimeoutField(WAIT_SECONDS),
  preview: previewField(),
});

/**
 * Refuses a path that is not absolute: the server's cwd is wherever the client started it, so a
 * relative path would be resolved against nothing the agent knows (`resolvePathArg` would do it silently).
 */
export function requireAbsolute(field: string, path: string | undefined): CliFailure | undefined {
  return path === undefined || isAbsolutePath(path)
    ? undefined
    : invalidInput(
        `${field} "${path}" is not an absolute path: give a full path (E:\\… or /mnt/e/…)`,
        {
          [field]: path,
        },
      );
}

/** True when `value` is a frame or asset id (`frm_…`, `ast_…`). */
const isImageId = (value: string): boolean =>
  FrameIdSchema.safeParse(value).success || AssetIdSchema.safeParse(value).success;

/** An image input is a `frm_`/`ast_` id or an absolute path; the first problem as a failure. */
export function requireImageInput(
  field: string,
  value: string | undefined,
): CliFailure | undefined {
  return value === undefined || isImageId(value) ? undefined : requireAbsolute(field, value);
}

/** Which fields an action takes; `required` ones must be there, `optional` ones may be. */
export interface FieldRow {
  readonly required?: readonly string[];
  readonly optional?: readonly string[];
}

/**
 * Refuses a call whose fields do not fit its action: a field outside the action's row is
 * `INVALID_INPUT` naming it (never ignored silently), and so is a required one that is missing.
 * `action` itself is always allowed.
 */
export function checkFields(
  tool: string,
  action: string,
  input: Readonly<Record<string, unknown>>,
  rows: Readonly<Record<string, FieldRow>>,
): CliFailure | undefined {
  const row = Object.hasOwn(rows, action) ? rows[action] : undefined;
  if (row === undefined) {
    return invalidInput(
      `${tool}: unknown action "${action}"; known: ${Object.keys(rows).join(', ')}`,
    );
  }
  const required = row.required ?? [];
  const takes = [...required, ...(row.optional ?? [])];
  const stray = Object.entries(input).find(
    ([key, value]) => value !== undefined && key !== 'action' && !takes.includes(key),
  );
  if (stray !== undefined) {
    return invalidInput(
      `${tool} ${action}: "${stray[0]}" does not apply to this action; it takes ${takes.length === 0 ? 'no fields' : takes.join(', ')}`,
      { field: stray[0] },
    );
  }
  const missing = required.find((key) => input[key] === undefined);
  return missing === undefined
    ? undefined
    : invalidInput(`${tool} ${action} needs "${missing}"`, { field: missing });
}

/**
 * The place fields of an `order` action: `to` the start or the end, or `before` / `after` an anchor
 * (`what` words it: a frame id, a project slug). Exactly one is given; the command refuses anything else.
 */
export const placeFields = (what: string) => ({
  to: z
    .enum(['first', 'last'])
    .optional()
    .describe('With order: put it at the start (first) or the end (last).'),
  before: z.string().min(1).optional().describe(`With order: put it right before this ${what}.`),
  after: z.string().min(1).optional().describe(`With order: put it right after this ${what}.`),
});

/** The `order` place an MCP input names, as the `onart … order` flags. */
export const placeFlags = (input: {
  readonly to?: 'first' | 'last' | undefined;
  readonly before?: string | undefined;
  readonly after?: string | undefined;
}) => ({
  first: input.to === 'first',
  last: input.to === 'last',
  before: input.before,
  after: input.after,
});
