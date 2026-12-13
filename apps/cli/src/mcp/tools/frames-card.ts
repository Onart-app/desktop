import { detachCommand, mainCommand, versionsCommand } from '../../frame-commands.ts';
import { succeed } from '../../studio-call.ts';
import { conciseFrame } from '../result.ts';
import { onStudio } from '../tool-context.ts';

import type { CliOutcome } from '../../studio-call.ts';
import type { ToolContext } from '../tool-context.ts';
import type { Frame } from '@onart/contracts';

/** A frame as the tool shows it: concise unless `detail: full`. */
export const shape = (frame: Frame, detail: 'concise' | 'full'): unknown =>
  detail === 'full' ? frame : conciseFrame(frame);

/** `versions`, `main` and `detach`: the commands' frames shown as the tool shows frames, concise unless `detail: full`. */
export function runCard(
  action: 'versions' | 'main' | 'detach',
  id: Frame['id'],
  tool: ToolContext,
  detail: 'concise' | 'full',
): Promise<CliOutcome> {
  return onStudio(tool, async (ctx) => {
    if (action !== 'versions') {
      const act = action === 'main' ? mainCommand : detachCommand;
      const outcome = await act(ctx, id, { author: tool.author });
      return 'error' in outcome
        ? outcome
        : succeed(shape(outcome.result, detail) as object, outcome.note);
    }
    const outcome = await versionsCommand(ctx, id);
    return 'error' in outcome
      ? outcome
      : succeed(
          {
            cardId: outcome.result.cardId,
            frames: outcome.result.items.map((frame) => shape(frame, detail)),
          },
          outcome.note,
        );
  });
}
