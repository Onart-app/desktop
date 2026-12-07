<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { formatFileSize } from '../../../shared/lib/index.ts';
import { CConfirm } from '../../../shared/ui/index.ts';

import type { useForGoodAsk, useSharedAsk } from '../delete-asks.ts';

/**
 * `<c-delete-asks :asks="deletion" />` — the two questions a delete of a model file may ask, drawn once by the page that offers the delete.
 * «Видалити назавжди?»: his file the drive's Recycle Bin cannot hold (too big for it, or the bin is off for the drive), the file's name and size
 * under the title. «Видалити спільний файл?»: a file other installed models need, the file and the models it breaks named under the title.
 * The studio's confirm dialog with «Видалити» on the danger tone and «Скасувати» focused; a long name is cut with its whole in the tooltip.
 * «Видалити» answers the delete that asked; it is sent again with the word (`forGood`, or `force` for the shared file).
 */
const props = defineProps<{
  /** What `useModelDelete` gives as `forGoodAsk` and `sharedAsk`. */
  asks: {
    forGoodAsk: ReturnType<typeof useForGoodAsk>;
    sharedAsk: ReturnType<typeof useSharedAsk>;
  };
}>();

const words = () => w().web.features.modelDelete;

const forGoodOpen = computed({
  get: () => props.asks.forGoodAsk.open.value,
  set: props.asks.forGoodAsk.setOpen,
});
const sharedOpen = computed({
  get: () => props.asks.sharedAsk.open.value,
  set: props.asks.sharedAsk.setOpen,
});
const forGood = computed(() => props.asks.forGoodAsk.file.value);
const shared = computed(() => props.asks.sharedAsk.file.value);
const size = computed(() =>
  forGood.value.bytes === null ? '' : formatFileSize(forGood.value.bytes),
);
</script>

<template>
  <c-confirm
    v-model:open="forGoodOpen"
    :title="words().forGoodTitle"
    :confirm-label="w().common.delete"
    @confirm="props.asks.forGoodAsk.confirm()"
  >
    <p class="c-delete-asks__file" data-testid="for-good-ask-file">
      <span class="c-delete-asks__name" :title="forGood.name">{{ forGood.name }}</span>
      <span v-if="size !== ''" class="c-delete-asks__size">{{ size }}</span>
    </p>
  </c-confirm>
  <c-confirm
    v-model:open="sharedOpen"
    :title="words().sharedTitle"
    :confirm-label="w().common.delete"
    @confirm="props.asks.sharedAsk.confirm()"
  >
    <p class="c-delete-asks__file" data-testid="shared-ask-file">
      <span class="c-delete-asks__name" :title="shared.name">{{ shared.name }}</span>
    </p>
    <p class="c-delete-asks__users" data-testid="shared-ask-models">
      {{ w().web.shared.lib.hubWords.alsoUsedBy(shared.models.join(', ')) }}
    </p>
  </c-confirm>
</template>

<style lang="sass" scoped>
// the name and its size on one line; a long name is cut, never wrapped
.c-delete-asks__file
  display: flex
  gap: space(2)
  min-width: 0
  margin: 0
  color: text-ink(2)

.c-delete-asks__name
  min-width: 0
  +truncate

.c-delete-asks__size
  flex: none

.c-delete-asks__users
  margin: 0
  color: text-ink(2)
</style>
