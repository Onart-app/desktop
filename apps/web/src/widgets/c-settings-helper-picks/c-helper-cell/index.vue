<script setup lang="ts">
import { computed, ref } from 'vue';

import {
  FIND_VALUE,
  noneWord,
  notHere,
  pickCell,
  pickOfChange,
  PENDING_WORD,
  useEffectivePicks,
  useHelperChoices,
  useHelperPicks,
  usePickedRow,
} from '../../../entities/helpers/index.ts';
import { useSettings } from '../../../entities/settings/index.ts';
import { useOpenHelperCatalog } from '../../../features/settings-nav/index.ts';
import { CCellSelect, CIcon } from '../../../shared/ui/index.ts';

import type { PickKind } from '../../../entities/helpers/index.ts';

/**
 * `<c-helper-cell kind="upscaler" label="Збільшення" :phone="phone" />` — one model cell of «Локальний рушій»: the one place the model of a kind is chosen (a catalog card never picks). Its menu holds
 * only the models of the kind that are here; with none the cell reads «немає» and its menu says «Немає моделей» and leads to the catalog («Знайти в каталозі»), so no model he did not install is ever offered or run.
 * A chosen file that went missing shows the download icon in the trailing slot, and its percent while a download runs. A pick is one `settings.set` and loads and downloads nothing. Another device than this PC reads the value and changes nothing.
 * Test ids: `helper-cell-<kind>`.
 */
const props = defineProps<{ kind: PickKind; label: string; phone: boolean }>();

const choices = useHelperChoices(props.kind);
const rows = computed(() => choices.data.value?.items ?? []);
const settings = useSettings();
const picks = useEffectivePicks(() => settings.data.value?.helpers);
const picked = usePickedRow(
  props.kind,
  () => picks.value?.[props.kind],
  // the cell's own rows hold the file, or have not arrived yet
  () =>
    choices.data.value === undefined ||
    rows.value.some((row) => row.file.toLowerCase() === picks.value?.[props.kind]?.toLowerCase()),
);
const cell = computed(() => pickCell(props.kind, rows.value, picks.value, picked.data.value));
// the rows come from the studio's cache at once: until then the cell keeps its height with a quiet mark, never a blank or «немає»
const nameless = computed(() => cell.value.summary === '' && choices.data.value === undefined);
const actions = useHelperPicks();
const openCatalog = useOpenHelperCatalog();
const open = ref(false);

/** A new value of the menu: a model is picked. */
function onModel(next: string | readonly string[] | null): void {
  const file = pickOfChange(typeof next === 'string' ? [next] : (next ?? []), cell.value.value);
  if (file === null) {
    return;
  }
  open.value = false;
  const row = rows.value.find((one) => one.file === file);
  void actions.pick(props.kind, file, row?.name ?? file);
}

/** The menu's last row: the catalog opens at the cell's kind. */
function onAction(value: string): void {
  if (value === FIND_VALUE) {
    void openCatalog(props.kind);
  }
}
</script>

<template>
  <c-cell-select
    v-model:open="open"
    class="c-helper-cell"
    mode="multi"
    :label="label"
    :model-value="cell.value"
    :entries="cell.entries"
    :summary="nameless ? PENDING_WORD : cell.summary"
    :empty-text="nameless ? PENDING_WORD : noneWord()"
    :note="cell.state.word ?? undefined"
    :hint="cell.state.absent && cell.summary !== '' ? notHere() : undefined"
    :readonly="phone"
    :data-testid="`helper-cell-${kind}`"
    @update:model-value="onModel"
    @action="onAction"
  >
    <template v-if="cell.state.absent && cell.summary !== ''" #trailing>
      <c-icon name="download" />
    </template>
  </c-cell-select>
</template>
