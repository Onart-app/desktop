<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { workspaceChoice } from '../../../entities/workspace/index.ts';
import { frameActionWords } from '../../../features/frame-actions/index.ts';
import {
  CCellSelect,
  CConfirm,
  CNoteLine,
  CSegmented,
  CSettingRow,
  CSwitch,
} from '../../../shared/ui/index.ts';
import { useDeleteWorkspace } from '../use-delete-workspace.ts';

import type { Workspace } from '@onart/contracts';
import type { WorkspaceDeleted } from '../use-delete-workspace.ts';

/**
 * `<c-workspace-delete ref="dialog" @deleted="…" />` + `dialog.ask(workspace)` — the one dialog that deletes a workspace: «Видалити назавжди» (the default, the user's) | «Перенести в простір», which adds the target (a select cell «Куди»),
 * «Зберегти колекції» | «В одну колекцію» (gone once a folder is missing, the move then says why) and, when the trash holds frames, the switch «Перенести кошик» (on);
 * with one other workspace «Куди» is a fact, not a select. The panel hangs from a fixed top (`top`), so a pick never moves the choices above it. One sentence says what moves where and how many; the danger
 * button then acts. No undo toast: it asked first. A refusal or a failure midway stays in the dialog as a word; pressing again finishes
 * (`useDeleteWorkspace`). `deleted` says which workspace the page shows next. The state is the composable's, the words `entities/workspace`'s.
 */
const emit = defineEmits<{
  /** The workspace is gone; the page shows `target` now. */
  deleted: [done: WorkspaceDeleted];
}>();

const wizard = useDeleteWorkspace((done) => {
  emit('deleted', done);
});
const { open, choice, targets, oneAvailable, busy } = wizard;

defineExpose({
  /** Opens the dialog for `workspace`. */
  ask: (workspace: Workspace) => {
    wizard.ask(workspace);
  },
});

const MODES = computed(() => [
  { value: 'purge', label: frameActionWords('purge').label },
  { value: 'move', label: w().web.widgets.cProjectsPanel.deleteWorkspace.moveToWorkspace },
]);
const KEEPS = computed(() => [
  { value: 'projects', label: w().web.widgets.cProjectsPanel.deleteWorkspace.keepCollections },
  { value: 'one', label: w().web.widgets.cProjectsPanel.deleteWorkspace.intoOne },
]);
const entries = computed(() => targets.value.map(workspaceChoice));

function pickMode(value: string): void {
  if (value === 'purge' || value === 'move') {
    wizard.choose({ mode: value });
  }
}

function pickKeep(value: string): void {
  if (value === 'projects' || value === 'one') {
    wizard.choose({ keep: value });
  }
}

function pickInto(value: string | readonly string[] | null): void {
  const target = targets.value.find((one) => one.id === value);
  if (target !== undefined) {
    wizard.choose({ into: target.id });
  }
}
</script>

<template>
  <c-confirm
    v-model:open="open"
    :title="wizard.title.value"
    :confirm-label="wizard.confirmLabel.value"
    :disabled="!wizard.ready.value"
    :busy="busy"
    keep
    fixed
    top
    @confirm="() => void wizard.confirm()"
  >
    <c-segmented
      v-if="!wizard.empty.value"
      fill
      :label="w().web.widgets.cProjectsPanel.deleteWorkspace.whatToDo"
      :model-value="choice.mode"
      :options="MODES"
      @update:model-value="pickMode"
    />
    <template v-if="choice.mode === 'move' && !wizard.empty.value">
      <c-cell-select
        :label="w().web.features.frameActions.whereLabel"
        fit
        :readonly="targets.length < 2"
        :model-value="choice.into ?? ''"
        :entries="entries"
        @update:model-value="pickInto"
      />
      <c-segmented
        v-if="oneAvailable"
        fill
        :label="w().web.widgets.cProjectsPanel.deleteWorkspace.how"
        :model-value="choice.keep"
        :options="KEEPS"
        @update:model-value="pickKeep"
      />
      <c-setting-row
        v-if="wizard.hasTrash.value"
        class="c-workspace-delete__trash"
        :title="w().web.widgets.cProjectsPanel.deleteWorkspace.moveTrash"
        :description="w().web.widgets.cProjectsPanel.deleteWorkspace.trashElse"
      >
        <c-switch
          :label="w().web.widgets.cProjectsPanel.deleteWorkspace.moveTrash"
          :model-value="choice.trash"
          @update:model-value="(value) => wizard.choose({ trash: value })"
        />
      </c-setting-row>
    </template>
    <p class="c-workspace-delete__sentence" data-testid="workspace-delete-sentence">
      {{ wizard.sentence.value }}
    </p>
    <c-note-line v-if="wizard.note.value !== null" strong role="alert">
      {{ wizard.note.value }}
    </c-note-line>
  </c-confirm>
</template>

<style lang="sass" scoped>
$bleed: calc(-1 * #{space(4)})
$two-lines: 2lh

// a setting row has the cells' padding: it takes the dialog's back, as a select cell does, so its text lines up with the title
.c-workspace-delete__trash
  margin-inline: $bleed

.c-workspace-delete__sentence
  +text(body)
  overflow-wrap: anywhere
  // two lines are kept, so a sentence that wraps to a second line does not move the buttons below it
  min-height: $two-lines
</style>
