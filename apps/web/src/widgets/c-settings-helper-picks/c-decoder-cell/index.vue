<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { FIND_VALUE } from '../../../entities/helpers/index.ts';
import { useOpenHelperCatalog } from '../../../features/settings-nav/index.ts';
import { CCellSelect } from '../../../shared/ui/index.ts';
import { useSharpPreviews } from '../use-sharp-previews.ts';

/**
 * `<c-decoder-cell :phone="phone" />` — the «Декодер превʼю» cell of «Локальний рушій»: what makes the live preview of a generation, chosen like the other helpers.
 * «Вимкнено» is the engine's rough built-in preview; «Авто» takes the installed decoder that fits the panel's chosen model (its hint names it, or says the engine makes its own preview); then one row per installed decoder
 * (the files that serve the same engine name are one row), each saying which of the installed image models it fits (`decoderCell` lists the menu). With no decoder installed the menu's last row leads to the catalog; nothing is offered
 * for download, and a pick of a file that is gone says so beside the label. A pick is one `settings.set`. Another device than this PC reads the value and changes nothing. Test id: `decoder-cell`.
 */
defineProps<{ phone: boolean }>();

const previews = useSharpPreviews();
const openCatalog = useOpenHelperCatalog();

/** A new value of the menu: «Вимкнено», «Авто» or a decoder. */
function onPick(next: string | readonly string[] | null): void {
  if (typeof next === 'string') {
    void previews.choose(next);
  }
}

/** The menu's last row: the catalog opens at the decoders. */
function onAction(value: string): void {
  if (value === FIND_VALUE) {
    void openCatalog('preview-decoder');
  }
}
</script>

<template>
  <c-cell-select
    class="c-decoder-cell"
    :label="w().web.shared.lib.engineWords.previewDecoderName"
    :model-value="previews.cell.value.value"
    :entries="previews.cell.value.entries"
    :summary="previews.cell.value.summary"
    :note="previews.cell.value.note"
    :readonly="phone"
    data-testid="decoder-cell"
    @update:model-value="onPick"
    @action="onAction"
  />
</template>
