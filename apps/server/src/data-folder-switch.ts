import { AppError } from '@onart/contracts';

import type { DataFolderCheck } from './data-folder-check.ts';
import type { StudioConfig } from './config.ts';
import type { SwitchDataFolderInput, SwitchDataFolderResult } from '@onart/contracts';

/** What `system.switchDataFolder` is made of. */
export interface DataFolderSwitchDeps {
  /** The judge of a folder as the data folder (`settings.dataFolderCheck`), asked again here: the shell's word is never trusted. */
  readonly check: DataFolderCheck;
  /** Why the studio is at work and must not be cut (a job, a helper call, a download, an install), or undefined. */
  readonly workReason: () => string | undefined;
  /** Serves the folder from now on and answers its config (`createApp`'s `switchFolder`); the old folder is back when it rejects. */
  readonly switchTo: (dataDir: string) => Promise<StudioConfig>;
}

/** The refusal of a studio that is at work: nothing changed, he tries again when it is idle. */
const busy = (message: string): AppError =>
  new AppError('CONFLICT', message, { details: { reason: 'busy' } });

/**
 * `system.switchDataFolder`: judges the folder, refuses while the studio is at work or an anonymous session lives, then makes the
 * studio serve the folder in this same process.
 * @throws {AppError} `INVALID_INPUT` (`invalid`, `why` the judge's reason), `CONFLICT` (`busy`), `INTERNAL` (`failed`, the old
 * folder back in force).
 */
export const makeSwitchDataFolder =
  (deps: DataFolderSwitchDeps) =>
  async (input: SwitchDataFolderInput): Promise<SwitchDataFolderResult> => {
    const verdict = await deps.check({ path: input.dataDir }, true);
    if (!verdict.ok) {
      if (verdict.reason === 'anonymous') {
        throw busy(verdict.message);
      }
      throw new AppError('INVALID_INPUT', verdict.message, {
        details: { reason: 'invalid', why: verdict.reason },
      });
    }
    const working = deps.workReason();
    if (working !== undefined) {
      throw busy(working);
    }
    const config = await deps.switchTo(verdict.path);
    return { switched: true, dataDir: config.dataDir };
  };
