<script setup lang="ts">
import { computed, ref } from 'vue';

import { isLoopbackHost, samePath, shortPath } from '../../shared/lib/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { CPageRow, CSettingsGate } from '../../shared/ui/index.ts';
import CFolderFact from './c-folder-fact/index.vue';
import CFolderRow from './c-folder-row/index.vue';
import { folderSpecs, OWN_FOLDER_KEYS, shownKeys } from './folders-view.ts';
import { useFolders } from './use-folders.ts';

import type { FolderKey } from './folders-view.ts';

/**
 * The folders the studio keeps — Галерея, Моделі, Рушій: the page asks for the ones its section holds with `keys` («Застосунок» the
 * gallery's, the engine block of «Локальний рушій» the models' and the engine's); the body is one `c-page-row` of cells (a row of the section's `c-page`, which draws the hairline above it), so two or more stand side by side as halves split
 * by a thin vertical hairline (stacked in a narrow panel) and the insets are the page's. Each is a full-width `c-field cell`(a note sits on the cell's label line; only the rare move states appear under the value). The path is
 * edited in place and committed on focus leaving the cell or Enter (one `settings.set`; empty sends `''`, back to the
 * default; Esc takes the edit back and keeps the page open); the buttons at its end are «open» and «change» (`c-path-buttons`; «change» exists only in the Electron shell). A new folder
 * is in force at once and says «Теку змінено» in a toast whose «Скасувати» points it back. Changing a folder
 * while the old one holds files asks once, in place: «У старій теці 3,9GB» with «Перенести» (`gallery.move`, `folders.move`, with a bar,
 * «Перенесення 1,1 з 3,9GB | 28%» and «Зупинити» before the switch; a done move is only the new path, its toast says «Скасувати») or
 * «Почати з порожньої» (`settings.set` and a toast with «Скасувати»); the studio's own `nothing-to-move` applies the folder at once.
 * A refusal goes under the row and keeps the typed text. Everything follows `settings.get`, `gallery.status` and their
 * events; the section keeps only the drafts and the pending choice. The phone shows the same rows as facts, with the
 * move's progress and results, and no editing. The page places it.
 */
const props = withDefaults(
  defineProps<{
    keys?: readonly FolderKey[];
    /**
     * The folder of another «Тека Onart» row standing beside these (the shell's, in the first run), or null. The Onart folder's row is not drawn when
     * that row holds the very folder it would; when it holds another, this row wears its own name.
     */
    besides?: string | null;
  }>(),
  { keys: () => [...OWN_FOLDER_KEYS], besides: null },
);
const emit = defineEmits<{
  /** A change of the Onart folder was asked while the row beside holds that folder: it is that row's to change. */
  beside: [];
}>();
// a row of a page: standing in a `c-page`, the layer draws the hairline above it
const t = () => w().web.widgets.cSettingsFolders;
defineOptions({ pageItem: true });
const row = ref<{ $el: HTMLElement } | null>(null);
// the form follows the device, not the width (`settings.set` is PC-only): a narrow PC window keeps editing
const readOnly = !isLoopbackHost(window.location.hostname);
const folders = useFolders(() => row.value?.$el ?? null);
const { settings } = folders;
// the Onart folder's row, when asked for, stands for the models' and the engine's while they lie in one folder
const sameBeside = computed(
  () =>
    props.besides !== null &&
    folders.rooted.value &&
    samePath(props.besides, folders.inForce('root')),
);
const asked = computed(() =>
  shownKeys(props.keys, folders.rooted.value).filter((key) => key !== 'root' || !sameBeside.value),
);
const shown = computed(() =>
  folderSpecs()
    .filter((spec) => asked.value.includes(spec.key))
    .map((spec) =>
      spec.key === 'root' && props.besides !== null ? { ...spec, label: t().label.ownRoot } : spec,
    ),
);
/** The folders share one row of cells, side by side (stacked in a narrow panel by the row). */
const cells = computed(() => Math.min(Math.max(shown.value.length, 1), 3) as 1 | 2 | 3);

// the first run asks the row to change a folder from a button of its own (the way out of a folder that will not do)
// (a press on the Onart folder's change reaches the engine's own row while the two lie in different folders)
defineExpose({
  change: (key: FolderKey): Promise<void> => {
    if (key === 'root' && sameBeside.value) {
      emit('beside');
      return Promise.resolve();
    }
    return folders.change(key === 'root' && !folders.rooted.value ? 'engine' : key);
  },
});

/** The value a phone row reads: what is configured, else the folder in force. */
const readValue = (key: FolderKey): string =>
  folders.configured(key) || folders.inForce(key) || t().none;

/** A read-only path is cut in the middle: the drive and the last folders stay. */
const shortOf = (key: FolderKey): string => shortPath(readValue(key));
</script>

<template>
  <c-settings-gate :pending="settings.isPending.value" :failed="settings.isError.value">
    <c-page-row ref="row" :cells="cells" data-testid="settings-folders">
      <template v-for="spec in shown" :key="spec.key">
        <c-folder-row
          v-if="!readOnly"
          v-model="folders.drafts[spec.key]"
          :folder="spec.key"
          :label="spec.label"
          :placeholder="folders.inForce(spec.key) || t().none"
          :path="folders.inForce(spec.key)"
          :readonly="folders.movingOf(spec.key)"
          :notes="folders.notes(spec.key)"
          @commit="() => void folders.commit(spec.key)"
          @pick="() => void folders.pick(spec.key)"
          @escape="(event) => folders.onEscape(spec.key, event)"
          @move="() => void folders.moveHere()"
          @only-new="() => void folders.onlyNew()"
          @retry="() => void folders.retry(spec.key)"
          @cancel="() => void folders.cancel(spec.key)"
        />
        <c-folder-fact
          v-else
          :folder="spec.key"
          :label="spec.label"
          :value="shortOf(spec.key)"
          :title="readValue(spec.key)"
          :notes="folders.notes(spec.key)"
        />
      </template>
    </c-page-row>
  </c-settings-gate>
</template>
