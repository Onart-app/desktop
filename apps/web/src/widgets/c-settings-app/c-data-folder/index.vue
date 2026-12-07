<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { focusLeft, isEnter } from '../../../shared/lib/index.ts';
import { computed, ref } from 'vue';

import { CField, CPageRow, CPathButtons, CSettingsGate } from '../../../shared/ui/index.ts';
import CAppNote from '../c-app-note/index.vue';
import { useDataFolder } from '../use-data-folder.ts';

/**
 * «Тека даних», a shell-only cell of the «Застосунок» section: the program's own setting, not the studio's, so the page draws it only where the Electron shell's bridge is and nothing here is in `config.json`. The page sets it as the right half of
 * the gallery folder's row. It is drawn only when the shell can change it (a folder set at start, `--data-dir`, is no cell, and the gallery folder takes the row): a `c-field cell` with «Обрати теку», edited in place; Enter (or focus leaving the field, or a pick) has the studio judge
 * the folder read-only, and then ONE inline confirm under the value, inside the cell — «[Відкрити (3 проєкти)] [Скасувати] Onart перезапуститься», the folder itself is in the field above (as the server resolved it) — before the shell restarts everything; the old folder stays as it is. A refusal goes under the
 * value in words. The page places it.
 */
const row = ref<{ $el: HTMLElement } | null>(null);
const data = useDataFolder(() => row.value?.$el ?? null);
const text = computed(() => w().web.widgets.cSettingsApp);

/** Enter judges the typed folder at once, and a good verdict takes the focus to «Відкрити». */
function onKeydown(event: KeyboardEvent): void {
  if (isEnter(event) && event.target instanceof HTMLInputElement) {
    event.preventDefault();
    void data.check(true);
  }
}

/** Focus leaving the cell checks the folder; moving to a button of the cell (the picker, the confirm) or the window losing focus does not. */
function onFocusOut(event: FocusEvent): void {
  if (focusLeft(event)) {
    void data.check();
  }
}
</script>

<template>
  <c-settings-gate :pending="data.info.isPending.value" :failed="false">
    <c-page-row
      v-if="data.folder.value.changeable"
      ref="row"
      :cells="1"
      class="c-data-folder"
      data-testid="app-data"
      @keydown.esc="data.onEscape"
      @focusout="onFocusOut"
    >
      <c-field
        v-model="data.draft.value"
        :class="{ 'c-data-folder__field_open': data.note.value.kind === 'confirm' }"
        cell
        muted
        :label="text.dataFolder.label"
        :placeholder="text.dataFolder.empty"
        :actions="!data.applying.value"
        :readonly="data.applying.value"
        data-testid="app-data-field"
        @input="data.onInput"
        @keydown="onKeydown"
      >
        <template #facts>
          <c-app-note :note="data.note.value" placement="line" />
        </template>
        <template #trailing>
          <c-path-buttons
            v-if="!data.applying.value"
            :path="data.folder.value.path"
            change
            test-id="app-data"
            @change="() => void data.pick()"
          />
        </template>
      </c-field>
      <c-app-note
        :note="data.note.value"
        placement="below"
        @confirm="() => void data.confirm()"
        @cancel="data.cancel"
      />
    </c-page-row>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
// the field and the confirm under its value: 4 px apart
.c-data-folder
  display: flex
  flex-direction: column
  gap: space(1)

// the confirm sits under the value: the cell gives up its bottom padding to it, so the cell keeps its 12 px under the last line
.c-data-folder__field_open
  padding-bottom: 0
</style>
