import { base } from './api-base.ts';
import {
  StorageBuildRemovedSchema,
  StorageEmptiedSchema,
  StorageRemoveBuildInputSchema,
  StorageUsageSchema,
} from './storage.ts';

// The `transfer` group (the move to another PC, in the same section) reaches `api.ts` through this file, which keeps that file inside its line cap.
export { transferProcedures } from './api-transfer.ts';

/**
 * The `storage` group of the API (the «Дисковий простір» section): what takes the user's disk, and the acts of freeing it that are
 * the studio's own (the trash, an old engine build). The deletes of a model file, a project or a workspace stay with their own
 * procedures; each row of `usage` names the one that deletes it.
 */
export const storageProcedures = {
  /**
   * What takes the disk, by kind and by drive: every place with its bytes measured on disk, its drive and whether it is read-only, the
   * drives' total and free room, and Onart's bytes on each. It answers from the last count and never waits for a walk (a place not
   * counted to its end says `counting`, with what was counted so far); `storage.changed` follows each new count. Changes nothing. Any host.
   */
  usage: base.output(StorageUsageSchema),
  /**
   * Deletes for good every trashed frame, through the same purge as `frames.purge` (a frame a running job reads, one whose drive is not
   * there and one in a read-only place stay in the trash and count as `left`), then counts the trashes again. `CONFLICT` (`details
   * { reason: 'moving' }`) while the gallery moves. It cannot be undone: the user's own act (the screen asks first), refused to agents.
   */
  emptyTrash: base.output(StorageEmptiedSchema),
  /**
   * Removes an engine build that is not in force (a row whose `free` is `engine-build`): a ComfyUI build by its install record, then
   * its folder and record when nothing of his is left in it; a `llama-b<n>` build the studio made. It checks again at the act:
   * `CONFLICT` with `details { reason }` from `BUILD_REMOVE_REFUSALS` for the build in force, a build being made or any build while an
   * install, update or sync runs, and a folder the studio did not make; `NOT_FOUND` for a key no row holds. Then it counts the engines
   * again. The same call removes the wheels a stopped engine install kept (a cache row whose `free` is `engine-cache`), refused the
   * same way while an install, update or sync runs. It cannot be undone: the user's own act (the screen asks first), refused to agents.
   */
  removeBuild: base.input(StorageRemoveBuildInputSchema).output(StorageBuildRemovedSchema),
};
