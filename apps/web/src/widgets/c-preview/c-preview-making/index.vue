<script setup lang="ts">
import { skipToken, useQuery } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import {
  inQueueOrder,
  isDrawingJob,
  useActiveJobs,
  VERSION_WORDS,
} from '../../../entities/frame/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import { isEscape, useLivePicture } from '../../../shared/lib/index.ts';
import { CImageStage } from '../../../shared/ui/index.ts';
import CPreviewHistory from '../c-preview-history/index.vue';
import { landedMain, makingView } from '../preview-making.ts';

import type { CardId, FrameId, TurnId } from '@onart/contracts';

/**
 * `<c-preview-making :card-id @open @close />` — the viewer's body for a card whose first frame has not landed (a request of several
 * seeds opened from its tile in the making): the stage draws the live preview of the seed that draws, with no pill and no line over it
 * (the history row under it says the whole request: the drawing seed filling with its percent, the waiting ones with their places;
 * `c-preview-history` with no frame). Until a preview comes the stage is empty and its footer says «Створюється». It has no side panel: a
 * frame in the making has no record to show. When the card's main lands it says `open` with that frame, and the page puts the frame in
 * the route in this view's place; when nothing is left to wait for (every seed ended with no frame) it says `close`. It loads and asks
 * the engine for nothing: it only reads the queue's jobs and the request's frames.
 */
const props = defineProps<{
  cardId: CardId;
}>();
const emit = defineEmits<{
  /** The card's main has landed: show this frame. */
  open: [id: FrameId];
  /** Leave the viewer (✗, Esc, the backdrop, or nothing left to wait for). */
  close: [];
}>();

const { orpc } = useStudioApi();
const jobs = useActiveJobs();
const mine = computed(() =>
  (jobs.data.value ?? []).filter((job) => job.cardId === props.cardId && job.batch === true),
);
const view = computed(() => makingView(mine.value));
/** The seed the stage shows: the one that draws; its cell wears the open ring. */
const drawing = computed(() => inQueueOrder(mine.value).find(isDrawingJob)?.id ?? null);
const picture = useLivePicture(() => view.value.previewUrl);

// the request is remembered while its jobs are in the queue: its frames are asked for after they have left it
const turnId = ref<TurnId | null>(null);
watch(
  mine,
  (list) => {
    turnId.value = list[0]?.turnId ?? turnId.value;
  },
  { immediate: true },
);
const made = useQuery(
  orpc.frames.list.queryOptions({
    input: computed(() => (turnId.value === null ? skipToken : { turnId: turnId.value })),
    staleTime: Infinity,
  }),
);
const main = computed(() => landedMain(made.data.value?.items ?? [], props.cardId));

watch(
  main,
  (frame) => {
    if (frame !== undefined) {
      emit('open', frame.id);
    }
  },
  { immediate: true },
);

/** Nothing is left to wait for: no seed of the card in the queue, and the request's frames, read now, hold no main of it. */
const idle = computed(
  () =>
    jobs.isSuccess.value &&
    mine.value.length === 0 &&
    main.value === undefined &&
    (turnId.value === null || (made.isSuccess.value && !made.isFetching.value)),
);
watch(
  idle,
  (now) => {
    if (now) {
      emit('close');
    }
  },
  { immediate: true },
);

/** Esc leaves the viewer, unless something inside has taken the key already. */
function onKeydown(event: KeyboardEvent): void {
  if (isEscape(event) && !event.defaultPrevented) {
    emit('close');
  }
}
onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <c-image-stage
    :item-key="`making:${cardId}`"
    :src="picture ?? ''"
    :size="picture === null ? undefined : view.size"
    :empty="picture === null"
    :note="picture === null ? VERSION_WORDS.working : undefined"
    counter=""
    :has-previous="false"
    :has-next="false"
    leave="close"
    reserve
    @close="emit('close')"
  >
    <template #bar>
      <c-preview-history :card="cardId" :watching="drawing" />
    </template>
  </c-image-stage>
</template>
