<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, nextTick, ref, watch } from 'vue';

import { CSwitchRow, CTopBlock } from '../../../shared/ui/index.ts';
import CEngineRows from '../c-engine-rows/index.vue';
import CEnvironmentBanner from '../c-environment-banner/index.vue';
import CEnvironmentRefusals from '../c-environment-refusals/index.vue';
import { useEngineView } from '../use-engine-view.ts';

/**
 * `<c-engine-step @change="…" />` — the first-run window's engine screen body: the PC's block on top (what this PC is, read as the screen opens and before
 * anything downloads; «Підключити сервер» for a PC with no card), the switch row «Локальна генерація» while nothing is installed (off: the step offers no download and the first run
 * does not return at the next starts; another device reads it as a fact), then what the parent puts in the default slot (the app's root folder), then the
 * same two engine rows as «Локальний рушій» (`c-engine-rows`: each with what it does and its own button, the download with its size, «Зупинити» while it runs with one
 * progress line under it, «Повторити» and the failure in words with its way out after a failure), why the installer refused to start, and under them the `place` slot, where the parent puts
 * the engine's folder row (the settings' own, so a pick, a check and a change read from the settings); `change` is the way out of a folder that will not do, which asks the parent
 * to change that folder. The parent places it and draws the heading and the way on.
 */
const emit = defineEmits<{
  change: [];
  /** Whether a white primary button (an update) stands on the screen: the parent's way on is then a plain one. */
  primary: [shown: boolean];
}>();
const engine = useEngineView();
const { view, readOnly, local, refusals } = engine;
const { shown: localShown, on: localOn, pick: pickLocal } = local;
const hasPrimary = computed(() => view.value?.action?.primary === true);
watch(hasPrimary, (shown) => emit('primary', shown), { immediate: true });
const root = ref<HTMLElement | null>(null);

const first = (): HTMLElement | null =>
  root.value?.querySelector<HTMLElement>('[data-env-first]:not(:disabled)') ?? null;

// the buttons arrive with the status: the first one takes the focus, so Enter downloads; later a press that removes the button
// (the download → «Зупинити») must not drop the focus on the page
let placed = false;
watch(
  () => [view.value?.state, view.value?.hardware?.tier],
  async () => {
    await nextTick();
    if (!placed && first() !== null) {
      placed = true;
      first()?.focus({ preventScroll: true });
    } else if (
      placed &&
      (document.activeElement === null || document.activeElement === document.body)
    ) {
      first()?.focus({ preventScroll: true });
    }
  },
  { immediate: true },
);
</script>

<template>
  <div
    v-if="view !== null"
    ref="root"
    class="c-engine-step"
    :data-state="view.state"
    data-testid="engine-step"
  >
    <c-environment-banner class="c-engine-step__banner" :view="view" />
    <c-switch-row
      v-if="localShown"
      :model-value="localOn"
      :title="w().web.entities.environment.localTitle"
      :description="w().web.entities.environment.localNote"
      :value="readOnly ? w().common.onOffWord(localOn) : undefined"
      test-id="engine-local"
      @update:model-value="(next) => void pickLocal(next)"
    />
    <slot />
    <c-top-block class="c-engine-step__rows">
      <c-engine-rows :engine="engine" @folder="emit('change')" />
    </c-top-block>
    <c-environment-refusals :refusals="refusals" @folder="emit('change')" />
    <slot name="place" />
  </div>
</template>

<style lang="sass" scoped>
.c-engine-step
  display: flex
  flex-direction: column
  gap: space(3)

// the banner stands first in the column: the column's own gap parts it from what follows, no block inset above it
.c-engine-step .c-engine-step__banner
  margin-top: 0
</style>
