<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CKbd from '../c-kbd/index.vue';
import CIcon from '../icons/c-icon/index.vue';

import type { IconName } from '../icons/registry.ts';
import type { Keycaps } from '../../lib/index.ts';

/**
 * `<c-empty-state icon="gallery" text="Ще немає кадрів" />` — what a view says when it has nothing to draw (the gallery, and
 * the popovers of the queue, the downloads and the history): the view's own icon, large (48 px with the 1.5 px line of every icon: the filter's «Усі кадри» picture
 * for the empty project, the thumbs for the voted views, the terminal under «Агент», the trash in «Кошик»; a larger icon, not boxes), a few words, an optional `hint` with its
 * keycaps (`kbd`; a `hint` may stand without them, as the phone's «Параметри»), and with `retry` an icon button that asks
 * for the load again; all centred in the area. The default slot holds the acts of the parent's own that fill it (the primary «Додати зображення») or
 * take a cut away (a small button). The parent places it.
 */
defineProps<{
  icon: IconName;
  text: string;
  /** The next step's verb, shown with `kbd` («Згенерувати» [Ctrl]+[Enter]). */
  hint?: string | undefined;
  kbd?: Keycaps | undefined;
  /** Draws the retry button: the load failed. */
  retry?: boolean;
}>();

const emit = defineEmits<{ retry: [] }>();
</script>

<template>
  <div class="c-empty-state">
    <c-icon class="c-empty-state__icon" :name="icon" />
    <span class="c-empty-state__text">{{ text }}</span>
    <span v-if="hint" class="c-empty-state__hint">
      {{ hint }}
      <c-kbd v-if="kbd" :keys="kbd" />
    </span>
    <c-icon-button v-if="retry" icon="retry" :label="w().common.retry" @click="emit('retry')" />
    <slot />
  </div>
</template>

<style lang="sass" scoped>
// centred in its area: the view's icon, large, over a few quiet words
.c-empty-state
  display: flex
  flex: 1
  flex-direction: column
  align-items: center
  justify-content: center
  gap: space(3)
  min-height: 100%
  padding: space(8) space(4)
  text-align: center

// the icon at the empty state's size: the same drawing, scaled
.c-empty-state__icon
  width: size(icon-empty)
  height: size(icon-empty)
  +tone(2, icon)

.c-empty-state__text
  +text(body, 2)

.c-empty-state__hint
  display: inline-flex
  align-items: center
  gap: space(2)
  +text(label, 3)
</style>
