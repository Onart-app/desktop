import { useFolderStatus, useGalleryStatus } from '../../entities/gallery-move/index.ts';

import type { FolderKey } from './folders-view.ts';
import type { AnyMoveStatus } from '../../entities/gallery-move/index.ts';

const idle: AnyMoveStatus = { state: 'idle' };

/**
 * The state of the move of each folder, read from the two statuses the studio keeps (`app/event-cache.ts` writes their events): the
 * gallery's own, and the models' and engine's, which names the folder it is about; a row never shows another folder's move.
 */
export function useMoveStates(): (key: FolderKey) => AnyMoveStatus {
  const galleryStatus = useGalleryStatus();
  const folderStatus = useFolderStatus();
  return (key) => {
    if (key === 'gallery') {
      return galleryStatus.data.value ?? idle;
    }
    const own = folderStatus.data.value;
    return own !== undefined && own.state !== 'idle' && own.kind === key ? own : idle;
  };
}
