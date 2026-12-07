import { useQueryClient } from '@tanstack/vue-query';

import { cachedFrame } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';

import { isMainFrame } from '@onart/contracts';

import type { Frame, FrameId } from '@onart/contracts';

/**
 * How many other versions go with the main frames of `ids` (a main takes its whole card in the trash, and a trashed card's
 * tile takes its rows out of it for good), read from what the lists and the viewer hold of them; a frame nothing is known of counts
 * for none. The toast of a trash and the question before a purge both word it. Call it in `setup`.
 */
export function useVersionsWith(): (ids: readonly FrameId[]) => number {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  return (ids) =>
    ids.reduce((sum, id) => {
      const known: Frame | undefined =
        queryClient.getQueryData<Frame>(orpc.frames.get.queryOptions({ input: { id } }).queryKey) ??
        cachedFrame(queryClient, orpc, id);
      return sum + (known !== undefined && isMainFrame(known) ? (known.versionCount ?? 1) - 1 : 0);
    }, 0);
}
