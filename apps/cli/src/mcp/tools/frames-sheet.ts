import { invalidInput } from '../../failure.ts';
import { sheetCommand } from '../../sheet-command.ts';
import { requireAbsolute } from '../schemas.ts';
import { onStudio } from '../tool-context.ts';

import type { CliOutcome } from '../../studio-call.ts';
import type { ToolContext } from '../tool-context.ts';

/** The fields of `frames {action: sheet}`. */
interface SheetInput {
  readonly turn?: string | undefined;
  readonly ids?: readonly string[] | undefined;
  readonly out?: string | undefined;
}

/**
 * `frames {action: sheet}`: one contact sheet of a turn or of frames named (one of the two); the picture comes back as an image,
 * and `out` (an absolute path of the agent's own) writes the PNG there too. Refuses a missing or double subject and a relative
 * path before any call.
 */
export function runSheet(input: SheetInput, tool: ToolContext): Promise<CliOutcome> | CliOutcome {
  const { turn, ids, out } = input;
  if ((turn === undefined) === (ids === undefined)) {
    return invalidInput('frames sheet needs "turn" or "ids", one of them', { field: 'turn' });
  }
  const relative = requireAbsolute('out', out);
  if (relative !== undefined) {
    return relative;
  }
  return onStudio(tool, (ctx) =>
    sheetCommand(ctx, tool.io, turn === undefined ? (ids ?? []) : [turn], { out }),
  );
}
