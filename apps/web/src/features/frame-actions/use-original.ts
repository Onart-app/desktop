import { isGeneratedFrame } from '@onart/contracts';
import { skipToken, useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { useOnlyFrame } from './use-only-frame.ts';

import type { Frame, FrameId } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/** The frame a generated frame repeats on another model (`of`), or undefined for any other frame. */
const originalIdOf = (frame: Frame | undefined): FrameId | undefined =>
  frame !== undefined && isGeneratedFrame(frame) ? frame.of : undefined;

/**
 * The frame the one selected frame repeats on another model, while that frame is still there (active): the id «Порівняти з оригіналом» opens it against,
 * else null (several frames, a frame that repeats none, an original gone to the trash or deleted). Reads the two records, cached. Call it in `setup`.
 */
export function useOriginalOf(selected: MaybeRefOrGetter<readonly FrameId[]>) {
  const { orpc } = useStudioApi();
  const { only, frame } = useOnlyFrame(selected);
  const originalId = computed(() =>
    frame.data.value?.id === only.value ? originalIdOf(frame.data.value) : undefined,
  );
  const original = useQuery(
    orpc.frames.get.queryOptions({
      input: computed(() =>
        originalId.value === undefined ? skipToken : { id: originalId.value },
      ),
      staleTime: Infinity,
    }),
  );
  return computed(() =>
    original.data.value?.id === originalId.value && original.data.value?.status === 'active'
      ? (originalId.value ?? null)
      : null,
  );
}

/**
 * «Порівняти з оригіналом»: the frame opens in the viewer against the frame it repeats on another model (the intent `open` with
 * `against` is the comparison). Does nothing for a frame that repeats none. Call it in `setup`.
 */
export function useCompareOriginal() {
  const { client } = useStudioApi();
  const store = useFrameStore();
  return async (id: FrameId): Promise<void> => {
    const against = originalIdOf(await client.frames.get({ id }));
    if (against !== undefined) {
      store.emit({ kind: 'open', id, against });
    }
  };
}
