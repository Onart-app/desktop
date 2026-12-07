<script setup lang="ts">
import CIcon from '../icons/c-icon/index.vue';

import type { IconName } from '../icons/registry.ts';

/**
 * `<c-hub-empty test-prefix="lora" icon="lora" text="LoRA немає" />` — a hub catalog section's empty state: an icon and
 * a few words, the body's one look for «LoRA немає», «Нічого не знайдено» and «Немає мережі», and the default slot after them for the next step
 * (a button: «Показати всі»). The parent places it; the test id `<test-prefix>-empty` is on its words.
 */
defineProps<{ testPrefix: string; icon: IconName; text: string }>();
</script>

<template>
  <div class="c-hub-empty">
    <span class="c-hub-empty__words" :data-testid="`${testPrefix}-empty`">
      <c-icon :name="icon" />
      <span>{{ text }}</span>
    </span>
    <slot />
  </div>
</template>

<style lang="sass" scoped>
.c-hub-empty
  display: flex
  align-items: center
  gap: space(2)
  padding: space(3) space(4)
  +text(body, 3)

.c-hub-empty__words
  display: flex
  align-items: center
  gap: space(2)
</style>
