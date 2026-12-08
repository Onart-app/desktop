<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../i18n/index.ts';
import { useStudioApi } from '../../api/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CMenu from '../c-menu/index.vue';
import { useMoreButton } from '../c-more-menu/use-more-button.ts';
import { showToast } from '../c-toast-host/toasts.ts';

import type { MenuEntry } from '../c-menu/menu-model.ts';

/**
 * `<c-path-buttons :path="folder" test-id="folder-models" @change="…" />` — what every path picker ends with: «open» shows `path` in Explorer on the PC
 * (`settings.openFolder`; a folder that is not there is a toast, «Теку не відкрито»), «change» asks the parent to pick another one. `change` is drawn only
 * where the parent can answer it (the Electron shell's folder dialog). With both, they fold into ONE folder button whose menu holds the two acts
 * (`<test-id>-menu`, the rows «Відкрити теку» and «Обрати теку»); with one, that act is its own icon button (`<test-id>-open` or `<test-id>-pick`).
 * `changeLabel` words «change» when «Обрати теку» is not what it does (the root's «Змінити»); `changeReason` refuses it with the reason beside its row (the row stays, dimmed);
 * `changeBusy` makes a lone «change» breathe while its dialog is open and the pick is judged.
 * A device that is not this PC draws no picker at all.
 */
const props = defineProps<{
  /** The folder «open» shows; without one (a path not yet chosen) «open» is not drawn. */
  path: string | null;
  /** «Change» is drawn and emits. */
  change: boolean;
  testId: string;
  /** The name of «change» when it is not «Обрати теку». */
  changeLabel?: string | undefined;
  /** Why «change» cannot work now: it is refused, and the reason stands beside its row. */
  changeReason?: string | undefined;
  /** The dialog «change» opened is still open, or what it brought is being judged: the button breathes (a lone «change» only). */
  changeBusy?: boolean | undefined;
}>();
const emit = defineEmits<{ change: [] }>();
const { client } = useStudioApi();
const { open: menuOpen, button, anchor } = useMoreButton();

const canOpen = computed(() => props.path !== null && props.path !== '');
const changeName = computed(() => props.changeLabel ?? w().common.pickFolder);

/** The two acts as the menu's rows; a refused «change» stays, dimmed, its reason its meta. */
const entries = computed<MenuEntry[]>(() => [
  { value: 'open', label: w().common.openFolder, icon: 'folder-eye', action: true },
  {
    value: 'change',
    label: changeName.value,
    icon: 'folder-gear',
    action: true,
    ...(props.changeReason === undefined
      ? {}
      : { disabled: true, meta: props.changeReason, hint: props.changeReason }),
  },
]);

/** Asks the studio to open the folder; the studio refuses a path that is no folder. */
async function open(): Promise<void> {
  if (props.path === null) {
    return;
  }
  try {
    await client.settings.openFolder({ path: props.path });
  } catch {
    showToast({ text: w().common.folderNotOpened, failed: true });
  }
}

/** A row of the menu does its act. */
function onAction(value: string): void {
  if (value === 'open') {
    void open();
  } else {
    emit('change');
  }
}
</script>

<template>
  <template v-if="canOpen && change">
    <c-icon-button
      ref="button"
      icon="folder-gear"
      :label="w().common.folder"
      :pressed="menuOpen"
      aria-haspopup="menu"
      :aria-expanded="menuOpen"
      :data-testid="`${testId}-menu`"
      @click="menuOpen = !menuOpen"
    />
    <c-menu
      v-model:open="menuOpen"
      mode="action"
      align="end"
      :anchor="anchor"
      :entries="entries"
      @action="onAction"
    />
  </template>
  <template v-else>
    <c-icon-button
      v-if="canOpen"
      icon="folder-eye"
      :label="w().common.openFolder"
      :data-testid="`${testId}-open`"
      @click="() => void open()"
    />
    <c-icon-button
      v-if="change"
      icon="folder-gear"
      :label="changeName"
      :reason="changeReason"
      :busy="changeBusy === true"
      :data-testid="`${testId}-pick`"
      @click="emit('change')"
    />
  </template>
</template>
