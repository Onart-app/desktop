<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref, watch } from 'vue';

import { useProjects } from '../../../entities/project/index.ts';
import { useFoldersStatus } from '../../../entities/settings/index.ts';
import { freeRoomLabel } from '../../../shared/lib/index.ts';
import { CDivider, CField, CPathButtons } from '../../../shared/ui/index.ts';
import { rootHoldsFrames, rootNote, rootTitle, studioHoldsFrames } from '../app-view.ts';
import CAppNote from '../c-app-note/index.vue';
import { useDataFolder } from '../use-data-folder.ts';

/**
 * `<c-root-folder />` — the first run's «Тека Onart» row: the root the data, the engine, the models and the gallery land
 * under, with the free room on its drive on the label line and «Змінити» (the path picker's change icon) on the right edge. «Змінити»
 * opens the system's folder dialog; the chosen folder is judged as a root (`settings.dataFolderCheck` with `root`), then the same one
 * inline confirm as «Тека даних» asks, and the shell writes the pointer and relaunches. It is drawn only where the shell can change
 * the folder (a packaged app, not a dev run or a pinned one) and once the studio's projects are known; while the studio holds a frame
 * «Змінити» is refused with its reason (the folder is then changed in «Застосунок», where the old folder stays beside). The parent places it.
 */
const root = ref<HTMLElement | null>(null);
const data = useDataFolder(() => root.value, 'root');
const projects = useProjects();
const folders = useFoldersStatus();

const shown = computed(() => data.folder.value.changeable && projects.data.value !== undefined);
// the parent learns where this row stands, so a second «Тека Onart» of the same folder is never drawn beside it
const emit = defineEmits<{ place: [path: string | null] }>();
watch(
  () => (shown.value ? data.folder.value.path : null),
  (path) => emit('place', path),
  { immediate: true },
);
defineExpose({ change: (): Promise<void> => data.pick() });
const reason = computed(() =>
  studioHoldsFrames(projects.data.value ?? []) ? rootHoldsFrames() : undefined,
);
const title = computed(rootTitle);
const note = computed(() =>
  rootNote(data.note.value, freeRoomLabel(folders.data.value?.data.free ?? null)),
);
</script>

<template>
  <div
    v-if="shown"
    ref="root"
    class="c-root-folder"
    data-testid="root-folder"
    @keydown.esc="data.onEscape"
  >
    <div class="c-root-folder__row">
      <c-field
        :model-value="data.folder.value.path"
        class="c-root-folder__field"
        :class="{ 'c-root-folder__field_open': data.note.value.kind === 'confirm' }"
        cell
        muted
        readonly
        :label="title"
        :actions="!data.applying.value"
        data-testid="root-folder-field"
      >
        <template #facts>
          <c-app-note :note="note" placement="line" />
        </template>
        <template #trailing>
          <c-path-buttons
            v-if="!data.applying.value"
            :path="data.folder.value.path"
            change
            :change-label="w().common.change"
            :change-reason="reason"
            test-id="root-folder"
            @change="() => void data.pick()"
          />
        </template>
      </c-field>
      <c-app-note
        :note="note"
        placement="below"
        @confirm="() => void data.confirm()"
        @cancel="data.cancel"
      />
    </div>
    <c-divider />
  </div>
</template>

<style lang="sass" scoped>
// the field and what stands under its value: 4 px apart
.c-root-folder__row
  display: flex
  flex-direction: column
  gap: space(1)

// the confirm sits under the value: the cell gives up its bottom padding to it, so the row keeps its 12 px under the last line
.c-root-folder__field_open
  padding-bottom: 0
</style>
