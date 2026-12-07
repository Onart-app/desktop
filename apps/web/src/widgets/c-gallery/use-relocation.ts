import { useMovePick, usePlaceDialog } from '../../features/frame-actions/index.ts';

import type { FrameId, ProjectId } from '@onart/contracts';

/** What the gallery tells `useRelocation` about its frames and its own state. */
interface RelocationOptions {
  /** Brings trashed frames back (`useSelectionActions().restore`): to their own project, or all into `projectId`. */
  restore: (ids: readonly FrameId[], projectId?: ProjectId) => Promise<void>;
  /** The project a frame on screen is in (a tile knows it; the grouped gallery's frames are in the page's project). */
  projectOf: (id: FrameId) => ProjectId | undefined;
  /** Whether the project a trashed frame was deleted from is gone (the frame's `projectDeleted`). */
  deletedOf: (id: FrameId) => boolean;
  /** The name of the project a trashed frame came from when that project is in the trash and can come back whole, else undefined. */
  revivableOf: (id: FrameId) => string | undefined;
  /** A move went through: the gallery drops its selection. */
  moved: () => void;
}

/**
 * The gallery's ways of changing a frame's project, all through the one dialog where frames go (`usePlaceDialog`):
 * «Відновити» from the trash (`askRestore`), «Перемістити…» from the frame menu, the selection bar and the key M (`openMove`: the project picker, whose last row opens the dialog),
 * and in the anonymous session «Зберегти в колекцію…» (the same `openMove`: straight to the dialog, which keeps instead of moving). Call it in `setup`.
 */
export function useRelocation(options: RelocationOptions) {
  const dialog = usePlaceDialog(options);
  const movePick = useMovePick(dialog, options);

  /** «Відновити» on these frames: always asks for the project. */
  function askRestore(ids: readonly FrameId[]): void {
    dialog.askRestore(
      ids.map((id) => ({
        id,
        projectId: options.projectOf(id),
        deleted: options.deletedOf(id),
        revivable: options.revivableOf(id),
      })),
    );
  }

  return { dialog, movePick, askRestore, openMove: movePick.ask };
}
