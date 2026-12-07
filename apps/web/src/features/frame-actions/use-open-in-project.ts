import { w } from '../../shared/i18n/index.ts';
import { cardIdOf } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';

import { useFrameStore } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { guarded } from './guarded.ts';

import type { FrameId } from '@onart/contracts';

/**
 * «Відкрити в колекції»: the frame's project, read from `frames.get` (cached), goes out as an intent that the studio page answers
 * (it opens the project and leaves the gallery the request to bring the frame's card into view: a version has no tile but its card's). A failure to read it is a toast. Call it in `setup`.
 */
export function useOpenInProject(): (id: FrameId) => Promise<void> {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const store = useFrameStore();
  return (id) =>
    guarded(w().web.features.frameActions.openCollectionFailed, async () => {
      const frame = await queryClient.query(orpc.frames.get.queryOptions({ input: { id } }));
      store.emit({ kind: 'open-in-project', card: cardIdOf(frame), projectId: frame.projectId });
    });
}
