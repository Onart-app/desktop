<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, nextTick, ref } from 'vue';

import CCellSelect from '../c-cell-select/index.vue';
import CConfirm from '../c-confirm/index.vue';

import type { MenuEntry } from '../c-menu/menu-model.ts';

/**
 * `<c-restore-dialog v-model:open :title :entries :target @choose @confirm />` — the one question where frames go: a `c-confirm` whose primary (`confirm-label`: «Відновити» from the trash, «Перемістити» between projects,
 * «Зберегти» out of the anonymous session) has the focus and whose slot is a `c-cell-select` «Куди» holding the projects
 * to go to (`usePlaceDialog` of `features/frame-actions` makes `title`, `entries`, `target`, `choose` and `confirm`; its
 * `c-place-dialog` draws this). A pick closes the cell's menu and sends the focus to the cell, so the dialog takes it back to
 * the primary and Enter confirms. With a `place` the projects stand under a first cell «Простір» (and are called «Проєкт»,
 * `label`) whose pick (`choose-place`) decides which projects `entries` hold; absent with one workspace.
 */
const props = withDefaults(
  defineProps<{
    /** The question («Відновити 3 кадри?»). */
    title: string;
    /** The projects to choose from. */
    entries: readonly MenuEntry[];
    /** The chosen row's value; empty: nothing is chosen yet (a deleted source leaves no default), and the primary waits. */
    target: string;
    /** The primary button's verb. */
    confirmLabel?: string;
    /** The projects cell's name. */
    label?: string | undefined;
    /** A cell over the projects' for the workspace they belong to; absent: only the projects. */
    place?: { label: string; entries: readonly MenuEntry[]; value: string } | undefined;
  }>(),
  {
    place: undefined,
  },
);

const nameShown = computed(() => props.label ?? w().web.features.frameActions.whereLabel);
const emit = defineEmits<{
  /** The projects cell picked a value. */
  choose: [value: string | readonly string[] | null];
  /** The workspace cell picked a value. */
  'choose-place': [value: string | readonly string[] | null];
  /** The primary button was pressed; the dialog is closed already. */
  confirm: [];
}>();

const open = defineModel<boolean>('open', { default: false });
const dialog = ref<{ focusInitial: () => void } | null>(null);

function choose(value: string | readonly string[] | null, event: 'choose' | 'choose-place'): void {
  if (event === 'choose') {
    emit('choose', value);
  } else {
    emit('choose-place', value);
  }
  void nextTick(() => {
    dialog.value?.focusInitial();
  });
}
</script>

<template>
  <c-confirm
    ref="dialog"
    v-model:open="open"
    :title="title"
    :confirm-label="confirmLabel ?? w().common.restore"
    :danger="false"
    :fixed="place !== undefined"
    :disabled="target === ''"
    initial="confirm"
    @confirm="emit('confirm')"
  >
    <c-cell-select
      v-if="place !== undefined"
      :label="place.label"
      fit
      :model-value="place.value"
      :entries="place.entries"
      @update:model-value="(value) => choose(value, 'choose-place')"
    />
    <c-cell-select
      :label="nameShown"
      :empty-text="w().web.shared.ui.restoreDialog.pickCollection"
      fit
      :model-value="target"
      :entries="entries"
      @update:model-value="(value) => choose(value, 'choose')"
    />
  </c-confirm>
</template>
