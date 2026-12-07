<script setup lang="ts">
import { CRestoreDialog } from '../../../shared/ui/index.ts';

import type { PlaceDialog } from '../use-place-dialog.ts';

/**
 * `<c-place-dialog :dialog />` — the dialog `usePlaceDialog` opens for «Відновити», «Перемістити…» and the anonymous session's
 * «Зберегти в колекцію…»: `c-restore-dialog` with the verb of the act, «Простір» over «Проєкт» (the workspace on screen
 * chosen; not drawn with one workspace) and the question «… кадр?». The gallery, the viewer and the projects panel (frames dropped
 * on a workspace) draw it the same way, each over its own `usePlaceDialog`.
 */
defineProps<{
  /** What `usePlaceDialog` returned. */
  dialog: PlaceDialog;
}>();
</script>

<template>
  <c-restore-dialog
    :open="dialog.open.value"
    :title="dialog.title.value"
    :confirm-label="dialog.confirmLabel.value"
    :label="dialog.label.value"
    :place="dialog.place.value"
    :entries="dialog.entries.value"
    :target="dialog.target.value"
    @update:open="dialog.setOpen"
    @choose="dialog.choose"
    @choose-place="dialog.choosePlace"
    @confirm="() => void dialog.confirm()"
  />
</template>
