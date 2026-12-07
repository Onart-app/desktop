import { skipToken, useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';

import type { FrameId } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/**
 * The one selected frame: its id (null for none or several) and its record (`frames.get`, cached), for the rows that read the frame itself
 * («Деталізувати», «Порівняти з оригіналом»). Call it in `setup`.
 */
export function useOnlyFrame(selected: MaybeRefOrGetter<readonly FrameId[]>) {
  const { orpc } = useStudioApi();
  const only = computed(() => {
    const ids = toValue(selected);
    return ids.length === 1 ? (ids[0] ?? null) : null;
  });
  const frame = useQuery(
    orpc.frames.get.queryOptions({
      input: computed(() => (only.value === null ? skipToken : { id: only.value })),
      staleTime: Infinity,
    }),
  );
  return { only, frame };
}
