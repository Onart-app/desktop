import {
  DegridModeSchema,
  FrameIdSchema,
  HelperIdSchema,
  PostProcessKindSchema,
} from '@onart/contracts';
import { z } from 'zod';

import { PP_PROCEDURES, postProcessCommand } from '../../commands.ts';
import { invalidInput } from '../../failure.ts';
import { authorOf } from '../author.ts';
import { shapeTurn } from '../result.ts';
import { toolWait, turnTailFields } from '../schemas.ts';
import { defineTool, onStudio } from '../tool-context.ts';

import type { CliOutcome } from '../../studio-call.ts';
import type { ToolContext } from '../tool-context.ts';

const PostprocessInput = z.strictObject({
  frame: FrameIdSchema.describe('The frame to work on (frm_…).'),
  kind: PostProcessKindSchema.describe(
    'upscale-2048: a 2048 px long side (degrid, the picked upscaler, downscale). upscale: the same to `scale` or `long_side`. cutout: the subject on a transparent background. restore: the picked restorer cleans the frame (JPEG, noise, blur) and keeps its size. whiten: a near-white background made pure #FFFFFF (an opaque picture; no model, no GPU); refused as CONFLICT reason nothing-to-whiten (ground white-already or not-white) when it would change nothing.',
  ),
  scale: z
    .number()
    .gt(1)
    .optional()
    .describe('upscale only: the factor of both sides (2 for x2). Give this or long_side.'),
  long_side: z
    .int()
    .positive()
    .optional()
    .describe(
      'upscale only: the long side in px the picture ends at, above the frame’s. Give this or scale.',
    ),
  helper: HelperIdSchema.optional().describe(
    'upscale, cutout, restore: a catalog row id (`upscaler:<file>`, `cutout:<file>`, `restorer:<file>`, from models {action: "helpers"}) to run this once. Leave off: the model the user picked. The user’s pick is theirs to change. With no model of the kind installed the call is refused: CONFLICT reason no-helper (kind), next `helpers`.',
  ),
  degrid: DegridModeSchema.optional().describe(
    'upscale only: on or off for this call; auto (default) follows the user’s setting.',
  ),
  ...turnTailFields({
    force: 'Make a new child frame even when one exists. Leave off: the cached child answers.',
    result: 'the child frame',
    ifNotLoaded:
      'When the procedure’s model is not in memory: refuse (default: MODEL_NOT_LOADED) or wait (waiting_model until it is loaded).',
  }),
});

/** The short `onart pp` name of a procedure kind (`upscale-2048` is `2048`). */
const procedureOf = (kind: string): string | undefined =>
  Object.entries(PP_PROCEDURES).find(([, value]) => value === kind)?.[0];

/** `postprocess`: `onart pp <procedure> <frame>`. */
export async function runPostprocess(
  input: z.infer<typeof PostprocessInput>,
  tool: ToolContext,
): Promise<CliOutcome> {
  const author = authorOf(tool.author, input.author);
  if (typeof author !== 'string') {
    return author;
  }
  const procedure = procedureOf(input.kind);
  if (procedure === undefined) {
    return invalidInput(`postprocess: no procedure for kind "${input.kind}"`, { kind: input.kind });
  }
  const wait = input.wait === false ? undefined : toolWait(input.wait_timeout_s, tool.io);
  const outcome = await onStudio(tool, (ctx) =>
    postProcessCommand(
      ctx,
      {
        procedure,
        frame: input.frame,
        author,
        force: input.force,
        ifNotLoaded: input.ifNotLoaded,
        scale: input.scale,
        longSide: input.long_side,
        helper: input.helper,
        degrid: input.degrid,
      },
      wait,
    ),
  );
  return shapeTurn(outcome);
}

/** The `postprocess` tool. */
export const postprocessTool = defineTool({
  name: 'postprocess',
  title: 'Post-process a frame',
  description:
    'Run a post-processing procedure (upscale-2048, upscale, cutout, restore, whiten) on a frame and return the child frame; the original stays. If the wait runs out the result has status "running" and a turn id: continue with jobs {action: "wait"}, never submit again.',
  input: PostprocessInput,
  annotations: {
    title: 'Post-process a frame',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  run: runPostprocess,
});
