<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { ref, watch } from 'vue';

import { isEnter, parentFolder, projectName, shellBridge } from '../../../shared/lib/index.ts';
import { CConfirm, CField, CNoteLine, CPathButtons, showToast } from '../../../shared/ui/index.ts';
import { useRelocateProject } from '../use-relocate-project.ts';

import type { Project } from '@onart/contracts';

/**
 * `<c-relocate-dialog v-model:open :project @submit />` — the small dialog of «Змінити теку…»: a path field holding
 * the project's current root and, in the field's trailing slot, «open» (the project's current folder in Explorer) and, only where the shell's bridge exists (`shellBridge()`, read when it draws), «change» (`c-path-buttons`), which opens the folder dialog in the current root's parent. It opens with the path selected in
 * the field (Ctrl+V replaces it). «Змінити» (or Enter in the field) makes the call (`useRelocateProject`) with the button busy
 * and the dialog open: done, it closes; refused, it stays with the draft and the refusal's words on the field's label line
 * (typing again clears them). A plain browser on the PC types the path.
 */
const props = defineProps<{
  /** The project whose folder changes; null while no menu asked. */
  project: Project | null;
}>();
const open = defineModel<boolean>('open', { default: false });
const relocate = useRelocateProject();

const draft = ref('');
/** The words of the last refusal, until the draft changes. */
const refusal = ref<string | null>(null);
const busy = ref(false);

// every opening starts from the project's current root
watch(open, (shown) => {
  if (shown) {
    draft.value = props.project?.outputRoot.win ?? '';
    refusal.value = null;
  }
});
watch(draft, () => {
  refusal.value = null;
});

async function submit(): Promise<void> {
  const folder = draft.value.trim();
  if (folder === '' || busy.value || props.project === null) {
    return;
  }
  busy.value = true;
  try {
    refusal.value = await relocate(props.project, folder);
  } finally {
    busy.value = false;
  }
  if (refusal.value === null) {
    open.value = false;
  }
}

/** The app's folder dialog, opening beside the current root; a cancelled one changes nothing. */
async function pick(): Promise<void> {
  const bridge = shellBridge();
  const current = props.project?.outputRoot.win;
  if (bridge === undefined) {
    return;
  }
  try {
    const parent = current === undefined ? null : parentFolder(current);
    const chosen = await (parent === null
      ? bridge.pickFolder('project')
      : bridge.pickFolder('project', parent));
    if (chosen !== null) {
      draft.value = chosen;
    }
  } catch {
    showToast({ text: w().common.folderPickerFailed, failed: true });
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (isEnter(event) && event.target instanceof HTMLInputElement) {
    event.preventDefault();
    event.stopPropagation();
    void submit();
  }
}
</script>

<template>
  <c-confirm
    v-model:open="open"
    :title="w().web.widgets.cProjectsPanel.relocate.title(project ? projectName(project) : '')"
    :confirm-label="w().common.change"
    :danger="false"
    initial="field"
    fixed
    keep
    :busy="busy"
    @confirm="() => void submit()"
  >
    <c-field
      v-model="draft"
      cell
      actions
      muted
      :label="w().web.widgets.cProjectsPanel.relocate.field"
      data-testid="relocate-field"
      @keydown="onKeydown"
    >
      <!-- the slot is always there: the field reads whether it has one once, so a `v-if` on the template would never show -->
      <template #facts>
        <c-note-line
          v-if="refusal !== null"
          strong
          inline
          role="alert"
          data-testid="relocate-refusal"
        >
          {{ refusal }}
        </c-note-line>
      </template>
      <template #trailing>
        <c-path-buttons
          :path="project?.outputRoot.win ?? null"
          :change="shellBridge() !== undefined"
          test-id="relocate"
          @change="() => void pick()"
        />
      </template>
    </c-field>
  </c-confirm>
</template>
