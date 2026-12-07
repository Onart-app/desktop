import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { alreadyInText } from '../../entities/collection/index.ts';
import { cachedFrame } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { useRestoreFrames } from './api-actions.ts';
import { useFavorite } from './use-favorite.ts';
import { useTrashFrames } from './use-trash.ts';

import type { FrameId } from '@onart/contracts';

/**
 * What frames carried onto the foot of the projects panel do: onto «Обране» they get the star (only the frames that lack it; every one
 * having it says so), onto «Кошик» they go to the trash. Both are the gallery's own acts, so the toast carries «Скасувати» and the row
 * stands in the history. A collection takes frames by `useCollectionActs().put`. Call it in `setup`.
 */
export function useFootDrops() {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const starred = (id: FrameId): boolean => cachedFrame(queryClient, orpc, id)?.favorite === true;
  const toggleStar = useFavorite(starred);
  const { bringBack } = useRestoreFrames();
  const trash = useTrashFrames(bringBack);

  /** Puts the star on the frames of `ids` that lack it. */
  async function favorite(ids: readonly FrameId[]): Promise<void> {
    const lacking = ids.filter((id) => !starred(id));
    if (lacking.length === 0) {
      showToast({ text: alreadyInText(w().web.features.frameActions.favoritesName) });
      return;
    }
    await toggleStar(lacking, true);
  }

  return { favorite, trash };
}
