<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { ref } from 'vue';

import CEngineLogo from '../c-engine-logo/index.vue';
import CHubMark from '../c-hub-files/c-hub-mark/index.vue';
import CTooltip from '../c-tooltip/index.vue';

/**
 * `<c-engine-row engine="comfy" name="ComfyUI" version="v0.40.0" latest><template #sub>…</template><template #end>…</template></c-engine-row>` — one engine's row of a settings
 * page's main block (`c-top-block`; one form for ComfyUI, llama.cpp and Onart itself): its mark (the height of the two lines, 48 px), the name (600), the version beside it in the tertiary tone with, when nothing newer is
 * shipped (`latest`), the status family's check by it («Остання версія» on hover) and no button; `words` is a state that has no version («Не встановлено»,
 * a step of an install). The mark is the project's own logo of `engine` (`c-engine-logo`) or the `logo` slot's (`onart`, whose mark is the ring «O»); the `sub` slot is a line close under the name (ComfyUI's flags, Onart's state), the two centred on the mark; the `end` slot is the row's buttons at the
 * right edge (the white «Оновити», the download, «Зупинити»), centred on the row. `wrap` lets a phone put the end under the line, on the same right edge, in place of squeezing the line. The parent places it and the block carries the side inset.
 */
defineProps<{
  engine: 'comfy' | 'llama' | 'onart';
  name: string;
  /** The version as the engine names it; absent while there is none to say. */
  version?: string | null | undefined;
  /** The engine is what the app ships: the check icon stands by the version. */
  latest?: boolean;
  /** A state in words in the version's place. */
  words?: string | null | undefined;
  /** What the words mean, as their tooltip (a server the studio does not update). */
  wordsHint?: string | null | undefined;
  /** On a phone the end goes under the line, at the right edge. */
  wrap?: boolean;
}>();
defineSlots<{ logo?: () => unknown; sub?: () => unknown; end?: () => unknown }>();
const wordsEl = ref<HTMLElement | null>(null);
</script>

<template>
  <div
    class="c-engine-row"
    :class="{ 'c-engine-row_wrap': wrap }"
    :data-engine="engine"
    :data-testid="`engine-row-${engine}`"
  >
    <slot name="logo">
      <c-engine-logo v-if="engine !== 'onart'" class="c-engine-row__logo" block :engine="engine" />
    </slot>
    <div class="c-engine-row__main">
      <div class="c-engine-row__title">
        <span class="c-engine-row__name">{{ name }}</span>
        <span v-if="version" class="c-engine-row__version" data-testid="engine-version">{{
          version
        }}</span>
        <c-hub-mark
          v-if="latest === true"
          class="c-engine-row__latest"
          icon="check"
          tone="ok"
          :label="w().web.shared.lib.engineWords.latestVersion"
          data-testid="engine-latest"
        />
        <span v-if="words" ref="wordsEl" class="c-engine-row__words" data-testid="engine-words">{{
          words
        }}</span>
        <c-tooltip v-if="words && wordsHint" :target="wordsEl" :text="wordsHint" />
      </div>
      <slot name="sub" />
    </div>
    <div class="c-engine-row__end"><slot name="end" /></div>
  </div>
</template>

<style lang="sass" scoped>
// logo | the name's line and the line under it, close together and centred on the logo | the button, centred on the row
.c-engine-row
  +status-line(line)
  display: grid
  grid-template-columns: auto minmax(0, 1fr) auto
  column-gap: space(3)
  align-items: center

// a phone: the end stands under the line, on the same right edge
.c-engine-row_wrap
  +phone
    grid-template-columns: auto minmax(0, 1fr)
    row-gap: space(2)

.c-engine-row__main
  display: flex
  flex-direction: column
  min-width: 0

.c-engine-row__title
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(1) space(2)

.c-engine-row__name
  +text(value)

.c-engine-row__version,
.c-engine-row__words
  +text(label)

.c-engine-row__end
  display: flex
  align-items: center
  gap: space(2)

.c-engine-row_wrap .c-engine-row__end
  +phone
    grid-column: 2
    flex-wrap: wrap
    justify-content: flex-end
</style>
