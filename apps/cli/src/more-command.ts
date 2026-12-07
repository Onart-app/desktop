import { MoreFramesInputSchema, SubmitResultSchema, TurnIdSchema } from '@onart/contracts';

import { invalidInput, isFailure, parseInput } from './failure.ts';
import { document } from './help-notes.ts';
import { runOnStudio } from './host.ts';
import { ask, succeed } from './studio-call.ts';

import type { CommandHost } from './host.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';

/** What `onart more` was given: a count of new frames, or `--seeds` (a comma list); neither is one new frame. */
interface MoreFlags {
  readonly count?: string | undefined;
  readonly seeds?: string | undefined;
}

/**
 * `onart more <trn_id> [count] [--seeds a,b,…]`: adds frames to a queued request, `count` new ones (default 1) or exactly those
 * seeds, a cancelled one of the request coming back (`generate.more`). Checked here before any call; answers the new job ids.
 */
async function moreCommand(
  ctx: StudioContext,
  turn: string,
  flags: MoreFlags,
): Promise<CliOutcome> {
  const turnId = TurnIdSchema.safeParse(turn);
  if (!turnId.success) {
    return invalidInput(`"${turn}" is not a turn id (trn_ and 10 characters)`);
  }
  if (flags.count !== undefined && flags.seeds !== undefined) {
    return invalidInput('Give a count or --seeds, not both');
  }
  const asked = flags.seeds ?? flags.count ?? '1';
  if (!/^\d+(?:,\d+)*$/.test(asked) || (flags.seeds === undefined && asked.includes(','))) {
    return invalidInput(
      `"${asked}" is not ${flags.seeds === undefined ? 'a whole number' : 'a seed list like 1,2,3'}`,
    );
  }
  const input = parseInput(
    MoreFramesInputSchema,
    {
      turnId: turnId.data,
      ...(flags.seeds === undefined
        ? { count: Number(asked) }
        : { seeds: asked.split(',').map(Number) }),
    },
    'Invalid request',
  );
  if (isFailure(input)) {
    return input;
  }
  const result = await ask(ctx, 'generate.more', SubmitResultSchema, (client, options) =>
    client.generate.more(input, options),
  );
  return succeed(result, `${String(result.jobIds.length)} frame(s) added to ${result.turnId}`);
}

/** Registers `onart more`: more frames for a queued request. */
export function registerMore(host: CommandHost): void {
  document(
    host.program
      .command('more')
      .description('add frames to a queued request')
      .argument('<turn>', 'trn_...')
      .argument('[count]', 'new frames on new random seeds (default 1)')
      .option('--seeds <list>', 'exactly these seeds, like 1,2,3; a cancelled one comes back')
      .action(async (turn: string, count: string | undefined, options: { seeds?: string }) => {
        await runOnStudio(host, (ctx) => moreCommand(ctx, turn, { count, seeds: options.seeds }));
      }),
    {
      example: 'onart more trn_0123456789 2',
      notes: [
        'Only for a request that still has a frame queued, waiting or running (a finished one gets variants by a new run). The new frames join the end of the queue; at most 64 frames per request. Answers the new job ids.',
      ],
    },
  );
}
