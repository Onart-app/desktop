import { base } from './api-base.ts';
import { SwitchDataFolderInputSchema, SwitchDataFolderResultSchema } from './system.ts';

/** The data folder's procedure, a member of the `system` group of the API. */
export const dataFolderProcedures = {
  /**
   * Makes the studio serve another data folder in this same process, with no restart: the old folder's work stops and its database
   * is closed, then the new folder opens behind the same listener. Only the shell's window calls it (any other client is
   * `FORBIDDEN`). `CONFLICT` (`details.reason: 'busy'`) while work or an anonymous session is under way, `INVALID_INPUT` (`invalid`,
   * `why` the judge's reason) for a folder the judge refuses, `INTERNAL` (`failed`) when the new folder does not open: the old
   * folder is then back in force.
   */
  switchDataFolder: base.input(SwitchDataFolderInputSchema).output(SwitchDataFolderResultSchema),
};
