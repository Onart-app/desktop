import { document } from './help-notes.ts';
import {
  authorOption,
  collect,
  projectThreadOptions,
  runOnStudio,
  textOptions,
  waitTimeoutOption,
  wholeNumber,
} from './host.ts';
import {
  PICKS_WAIT_SECONDS,
  picksCommand,
  postCommand,
  waitPicksCommand,
} from './picks-commands.ts';

import type { CommandHost } from './host.ts';
import type { PicksFlags, PostFlags, WaitPicksFlags } from './picks-commands.ts';

/** Registers `onart picks`, `onart wait-picks` and `onart post`: the agent's side of the gallery. */
export function registerPicks(host: CommandHost): void {
  const { program, io } = host;

  document(
    projectThreadOptions(
      program
        .command('picks')
        .description("the user's votes, trash and comments on frames, as a journal"),
    )
      .option('--since <seq>', 'only the changes after this journal number', wholeNumber(0))
      .option('--limit <n>', 'at most this many changes (up to 500)', wholeNumber(1))
      .action(async (flags: PicksFlags) => {
        await runOnStudio(host, (ctx) => picksCommand(ctx, flags));
      }),
    {
      example: 'onart picks --project demo',
      notes: [
        'Answers { lastSeq, more, changes, current }. A dislike marks a frame the user does not want: skip it, do not delete it.',
      ],
    },
  );

  document(
    waitTimeoutOption(
      projectThreadOptions(
        program
          .command('wait-picks')
          .description('wait until the user votes on, trashes or comments a frame'),
      ).option('--since <seq>', 'journal number to read after (default: now)', wholeNumber(0)),
      PICKS_WAIT_SECONDS,
    )
      .option('--settle <ms>', 'gather a burst of changes this long (2000)', wholeNumber(0))
      .option('--by <who>', 'whose changes count: user (default) or any')
      .action(async (flags: WaitPicksFlags) => {
        await runOnStudio(host, (ctx) => waitPicksCommand(ctx, io, flags));
      }),
    {
      example: 'onart wait-picks --project demo --since 12',
      notes: ['Then it prints what picks prints. Exit 3 on timeout, with { lastSeq } in details.'],
    },
  );

  document(
    authorOption(
      textOptions(
        projectThreadOptions(
          program.command('post').description('leave a note in the gallery under your latest turn'),
        ),
        'message',
        'the note, up to 4000 characters',
        'the note',
      )
        .option('--frame <id>', 'a frame the note names; repeatable, up to 50', collect)
        .option('--about <trn>', 'the turn it is about (default: your newest)'),
      'agent:<name>',
    ).action(async (flags: PostFlags) => {
      await runOnStudio(host, (ctx) => postCommand(ctx, io, flags));
    }),
    {
      example: 'onart post --project demo --message "Four variants" --frame frm_0123456789',
      notes: ['Answers { turnId, threadId, about, frames }; the frames show as thumbnails.'],
    },
  );
}
