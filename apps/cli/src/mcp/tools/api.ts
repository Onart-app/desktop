import { z } from 'zod';

import { scrubbed } from '../../answer-kit.ts';
import { apiCommand, apiListCommand } from '../../api-command.ts';
import { invalidInput } from '../../failure.ts';
import { MAX_RESULT_CHARS } from '../result.ts';
import { defineTool, onStudio } from '../tool-context.ts';

import type { CliOutcome } from '../../studio-call.ts';
import type { ToolContext } from '../tool-context.ts';
import type { ProcedureEffect } from '@onart/contracts';

/** The fields both api tools take. */
const ApiInput = z.strictObject({
  procedure: z
    .string()
    .min(1)
    .describe(
      'group.procedure, e.g. frames.list. For api_read, "list" prints the procedures with their effect, who may call them and their input as JSON Schema.',
    ),
  group: z
    .string()
    .optional()
    .describe('With procedure "list": only this group (frames) or one procedure (frames.list).'),
  input: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      'The procedure\'s input object, as the list shows it. A path field takes an absolute path (E:\\… or /mnt/e/…); a file field takes "@<absolute path>", sent as an upload.',
    ),
});

/** What only `api_change` takes besides: the user's word for an act with no way back. */
const ChangeInput = ApiInput.extend({
  yes: z
    .boolean()
    .optional()
    .describe(
      'Set true only after your user agreed to an act with no way back (a delete for good, the queue cleared, the gallery moved). Without it such a call answers CONFIRM_NEEDED and does nothing.',
    ),
});
type ApiToolInput = z.infer<typeof ChangeInput>;

/** The call log's action for an api call: `api.<procedure>` (the same as `onart api`). */
const apiAction = (input: ApiToolInput): string => `api.${input.procedure}`;

/** The effects each tool takes. */
const TOOL_EFFECTS: Readonly<Record<'api_read' | 'api_change', readonly ProcedureEffect[]>> = {
  api_read: ['read'],
  api_change: ['change', 'destroy'],
};

/** A result too long for an MCP result is a refusal that says how to ask for less, never a cut one. */
function fitting(outcome: CliOutcome): CliOutcome {
  if ('error' in outcome) {
    return outcome;
  }
  const size = JSON.stringify(outcome.result).length;
  return size <= MAX_RESULT_CHARS
    ? outcome
    : invalidInput(
        `The result is ${String(size)} characters, over the ${String(MAX_RESULT_CHARS)} an MCP result carries: ask for less (a limit or a filter in the input, or for "list" one group)`,
        { size },
      );
}

async function runApi(
  tool: 'api_read' | 'api_change',
  input: ApiToolInput,
  context: ToolContext,
): Promise<CliOutcome> {
  if (input.procedure === 'list') {
    if (tool === 'api_change' || input.input !== undefined) {
      return invalidInput(
        'list takes only "group" and goes to api_read: api_read {procedure: "list", group?}',
      );
    }
    return fitting(apiListCommand(input.group));
  }
  if (input.group !== undefined) {
    return invalidInput('"group" goes only with procedure "list"');
  }
  const outcome = await onStudio(
    context,
    (ctx) =>
      apiCommand(ctx, context.io, {
        procedure: input.procedure,
        ...(input.input !== undefined && { input: input.input }),
        absoluteOnly: true,
        refuseEffect: (effect) =>
          TOOL_EFFECTS[tool].includes(effect)
            ? undefined
            : `${input.procedure} is a ${effect} procedure: call it with ${effect === 'read' ? 'api_read' : 'api_change'}`,
      }),
    input.yes === true ? { confirmed: true } : undefined,
  );
  // no place of the PC but a picture's, as in every default answer
  const plain = 'error' in outcome ? outcome : { ...outcome, result: scrubbed(outcome.result) };
  return tool === 'api_read' ? fitting(plain) : plain;
}

/** `api_read`: any read procedure of the studio API, and the list of all procedures. */
export const apiReadTool = defineTool({
  name: 'api_read',
  title: 'Onart API read',
  description:
    'Look at anything the studio knows through its API: pass procedure "list" first for the procedures, their effect and input schemas, then call a read one (frames.list, settings.get, profiles.list, ...). Returns { result }. Changes nothing; for procedures that change, use api_change.',
  input: ApiInput,
  annotations: {
    title: 'Onart API read',
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  callAction: apiAction,
  run: (input, context) => runApi('api_read', input, context),
});

/**
 * `api_change`: any procedure that changes the studio (effect `change`, or `destroy`). An act with no way back answers
 * `CONFIRM_NEEDED` until the user's word is given as `yes`; the destructive hint stays off, as MCP's hint is per tool.
 */
export const apiChangeTool = defineTool({
  name: 'api_change',
  title: 'Onart API change',
  description:
    'Call a procedure of the studio API that changes something (profiles.save, frames.import, memory.load, ...; api_read {procedure: "list"} shows the effect of each). Only what your brief allows. A delete for good (frames.purge, projects.delete with purge, models, profiles, presets), clearing the queue or moving the gallery needs your user\'s word: ask first, then repeat with yes: true. NO_ANSWER means it may have happened: look before repeating. Returns { result }.',
  input: ChangeInput,
  annotations: {
    title: 'Onart API change',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  callAction: apiAction,
  run: (input, context) => runApi('api_change', input, context),
});
