<script setup lang="ts">
import { computed } from 'vue';

import {
  notesDoc,
  notesFor,
  updateView,
  useUpdateAct,
  useUpdateNotice,
  useUpdateStatus,
} from '../../entities/update/index.ts';
import { language, w } from '../../shared/i18n/index.ts';
import { isLoopbackHost } from '../../shared/lib/index.ts';
import { CButton, CDoc, CModalBox } from '../../shared/ui/index.ts';

/**
 * `<c-update-modal />` — the notice of a newer release, once per version on this client (`useUpdateNotice`): a `c-modal-box` (its layer, backdrop, Esc, Tab and focus
 * are the box's) with the title, the version, the release's notes in the device's language (the section under `## Українська` or `## English`, the whole body when the notes have
 * neither, nothing but the version when they are empty) drawn as a document, and the foot: «Пізніше» and, on the PC only, «Оновити», which starts the update the settings row starts.
 * Every way of closing it remembers the version. The app root draws it while `open` holds. Test ids: `update-modal`, `update-modal-notes`, `update-modal-later`, `update-modal-install`.
 */
const { release, open, dismiss } = useUpdateNotice();
const status = useUpdateStatus();
const act = useUpdateAct();
const view = computed(() =>
  status.data.value === undefined ? undefined : updateView(status.data.value),
);
// another device sees the notes and no «Оновити»: updating stops the studio and runs an installer on the PC
const onPc = isLoopbackHost(window.location.hostname);
const blocks = computed(() =>
  release.value === null ? [] : notesDoc(notesFor(release.value.notes, language.value)),
);

/** «Оновити»: the act starts (the row and the bar follow it), and the notice is done; a refusal leaves it to the row's own line. */
async function install(): Promise<void> {
  dismiss();
  try {
    await act.apply();
  } catch {
    // the studio refused or did not answer: the row keeps the state the status events tell
  }
}
</script>

<template>
  <c-modal-box
    v-if="open && release !== null"
    :label="w().web.widgets.cUpdateModal.title"
    size="sheet"
    backdrop-testid="update-modal-backdrop"
    data-testid="update-modal"
    @close="dismiss"
  >
    <div class="c-update-modal">
      <div class="c-update-modal__head">
        <h2 class="c-update-modal__title">{{ w().web.widgets.cUpdateModal.title }}</h2>
        <span class="c-update-modal__version">{{
          w().web.widgets.cSettingsUpdate.version(release.version)
        }}</span>
      </div>
      <div v-if="blocks.length > 0" class="c-update-modal__notes" data-testid="update-modal-notes">
        <c-doc :blocks="blocks" />
      </div>
      <div class="c-update-modal__foot">
        <c-button quiet compact data-testid="update-modal-later" @click="dismiss">
          {{ w().web.widgets.cUpdateModal.later }}
        </c-button>
        <c-button
          v-if="onPc"
          compact
          :disabled="view?.canApply !== true"
          data-testid="update-modal-install"
          @click="() => void install()"
        >
          {{ w().web.widgets.cSettingsUpdate.update }}
        </c-button>
      </div>
    </div>
  </c-modal-box>
</template>

<style lang="sass" scoped>
// the head, the notes (scrolling past a few lines inside the box), the foot, on the page's own insets
.c-update-modal
  display: flex
  flex-direction: column
  gap: space(3)
  min-height: 0
  +page-padding

.c-update-modal__head
  display: flex
  flex-direction: column
  gap: space(1)

.c-update-modal__title
  margin: 0
  +text(label)

.c-update-modal__version
  +text(body, 3)

.c-update-modal__notes
  min-height: 0
  max-height: size(field-max-h)
  overflow-y: auto
  +custom-scroll

.c-update-modal__foot
  display: flex
  align-items: center
  justify-content: flex-end
  gap: space(2)
</style>
