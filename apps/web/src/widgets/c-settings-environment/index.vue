<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import { computed, nextTick, ref, watch } from 'vue';

import { CPage, CSettingsGate, CSwitchRow, CTopBlock } from '../../shared/ui/index.ts';
import CEngineRows from './c-engine-rows/index.vue';
import CEnvironmentBanner from './c-environment-banner/index.vue';
import CEnvironmentRefusals from './c-environment-refusals/index.vue';
import { useEngineView } from './use-engine-view.ts';

/**
 * The engine section of the settings page, a `c-page` with no head: the PC's block, the switch, the engines' block and the refusals under it are free blocks of it (each brings its own look, so the page draws
 * no hairline above them). The PC's block (`c-environment-banner`) says only what this PC is (the card and its memory; «Підключити сервер» when it has none) and the switch row «Локальна генерація»
 * (`c-switch-row`) stands under it while no engine is installed: off, ComfyUI's row says so and offers no download; on again, the download is offered at once. One raised block (`c-top-block`, the form of «Подяки»'s top) holds the two local engines as
 * rows of one form (`c-engine-rows`), ComfyUI then llama.cpp, in every state of both: the logo, the name, the version and, when nothing newer is shipped, the status family's check by it
 * («Остання версія») and no button; what the engine does under the name («Генерує зображення», «Запускає асистента») or its flags once it is installed; and the row's own button at its end — the download with its size, «Зупинити»
 * while it runs, «Повторити» after a failure, with an update the white «Оновити рушій» (one engine at a time) and what moves beside the version («→ v0.45.0, пакети»). While an engine installs or updates one progress line
 * stands under its row only: the step's word on the left and the bytes of the whole install with the percent on the right. After a failure the copy icon «Копіювати звіт» stands in the row and the failure in
 * words (its typed reason and its way out, such as «Обрати теку», which puts the caret in the engine's folder) under it. An inset hairline parts the two rows; below another the `paths` slot holds the models' and the engine's
 * folders, side by side (the page assembles it: a widget never imports a sibling); the slot reads its own data, so it stands in every state of the engine's status, a failed or pending read included (a broken engine is when its
 * folder is changed). The rows come from `environment.status` and its events (`entities/environment` decides the layout in `environmentView` and `llamaView`); the section
 * keeps no copy of the state, and while the status is on its way or the studio does not answer the rows say so (`c-settings-gate`) and the paths stay. A job or a helper call that runs or waits disables the button («Черга не порожня»);
 * an idle ComfyUI is stopped first, llama.cpp's helper is stopped by its switch, in the lane's turn. A refusal of the installer shows under the block as short facts; a device
 * that is not this PC (any host but its own; the width does not decide) shows the same facts and no actions («Лише з ПК»). The page places it and draws the title.
 */
const engine = useEngineView();
const { env, view, llama, readOnly, local, refusals } = engine;
const { shown: localShown, on: localOn, pick: pickLocal } = local;
/** The hardware banner stands right over the engine block (the local switch is the one row that may part them). */
const underBanner = computed(() => view.value?.hardware != null && !localShown.value);
const page = ref<{ $el: HTMLElement } | null>(null);
const root = computed(() => page.value?.$el ?? null);

/** The way out of a folder that will not do: the caret goes into the engine's folder, in the block's own paths row. */
function changeFolder(): void {
  root.value?.querySelector<HTMLElement>('[data-folder-field="engine"] input')?.focus();
}

// a press on the button that the new state removes (the download → «Зупинити») must not drop the focus on the page
watch(
  () => [view.value?.state, llama.value?.state],
  async () => {
    await nextTick();
    const active = document.activeElement;
    if (root.value !== null && (active === null || active === document.body)) {
      root.value.querySelector<HTMLElement>('[data-env-first]')?.focus();
    }
  },
);
</script>

<template>
  <c-page
    ref="page"
    class="c-settings-environment"
    :data-state="view?.state"
    data-testid="settings-environment"
  >
    <c-environment-banner
      v-if="view !== null"
      class="c-settings-environment__banner"
      :view="view"
    />
    <c-switch-row
      v-if="localShown"
      :model-value="localOn"
      :title="w().web.entities.environment.localTitle"
      :description="w().web.entities.environment.localNote"
      :value="readOnly ? w().common.onOffWord(localOn) : undefined"
      test-id="engine-local"
      @update:model-value="(next) => void pickLocal(next)"
    />
    <c-top-block
      class="c-settings-environment__block"
      :class="{ 'c-settings-environment__block_under': underBanner }"
    >
      <c-engine-rows v-if="view !== null" :engine="engine" @folder="changeFolder" />
      <c-settings-gate v-else :pending="env.isPending.value" :failed="env.isError.value" />
      <template v-if="$slots.paths" #foot><slot name="paths" /></template>
    </c-top-block>
    <c-environment-refusals v-if="view !== null" :refusals="refusals" @folder="changeFolder" />
  </c-page>
</template>

<style lang="sass" scoped>
// the banner's own gap under it is the one between the two blocks: the engine block right under it takes none above
.c-settings-environment__block_under
  margin-top: 0
</style>
