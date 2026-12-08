<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import {
  CButton,
  CFolderCell,
  CIcon,
  CNoteLine,
  CPathButtons,
  CProgress,
  CTooltip,
} from '../../../../shared/ui/index.ts';
import { shallowReactive } from 'vue';

import type { LocalInstallView, PartId } from '../local-install-view.ts';
import type { ComponentPublicInstance } from 'vue';

/**
 * `<c-first-run-local :view="view" @retry="…" @pick-folder="…" />` — the first screen's rows. The first is the folder for the engines and the models (`c-folder-cell`: its free room at
 * the label line's end, its path whole, «Обрати теку» at the value line's end where a folder dialog can open, a refusal under the path; test ids `first-run-folder`,
 * `first-run-folder-refusal`). Then ComfyUI, llama.cpp, the first image model and the assistant, each
 * [its icon | its name over what it is (and, while it runs, the progress bar) | its end cell]. The end cell is the part's size while it waits to be fetched,
 * «0,5GB з 4,1GB» while it runs, «У черзі» while it waits its turn, a check and «Встановлено» once it is here and a quiet «Повторити» (for that part only)
 * after a failure, whose second line then says it failed. A name too long for the row is cut with «…» and said whole in its tooltip. Under the rows, one note line when the install
 * was refused to start. The install button and the facts line are the window's: this only shows the parts. Test ids: `local-part-<id>`, `local-part-<id>-retry`, `local-note`.
 */
defineProps<{
  view: LocalInstallView;
  /** Why the last start was refused, in one line; it stands in the note's place. */
  refusal: string | null;
}>();
defineEmits<{ retry: [id: PartId]; pickFolder: [] }>();

const names = shallowReactive(new Map<PartId, HTMLElement>());
function holdName(id: PartId, element: Element | ComponentPublicInstance | null): void {
  if (element === null) {
    names.delete(id);
  } else {
    names.set(id, element as HTMLElement);
  }
}
</script>

<template>
  <div class="c-first-run-local">
    <ul class="c-first-run-local__rows">
      <li
        v-if="view.folder !== null"
        class="c-first-run-local__row c-first-run-local__row_folder"
        data-testid="first-run-folder"
      >
        <c-folder-cell
          class="c-first-run-local__folder"
          :label="view.folder.name"
          :path="view.folder.path"
          :facts="view.folder.free"
        >
          <template v-if="view.folder.pick !== null" #trailing>
            <c-path-buttons
              :path="null"
              change
              test-id="first-run-folder"
              :change-busy="view.folder.pick.busy"
              :change-reason="view.folder.pick.reason"
              @change="$emit('pickFolder')"
            />
          </template>
          <template v-if="view.folder.refusal !== null" #note>
            <c-note-line strong role="alert" data-testid="first-run-folder-refusal">{{
              view.folder.refusal
            }}</c-note-line>
          </template>
        </c-folder-cell>
      </li>
      <li
        v-for="part in view.parts"
        :key="part.id"
        class="c-first-run-local__row"
        :data-state="part.state"
        :data-testid="`local-part-${part.id}`"
      >
        <c-icon :name="part.icon" class="c-first-run-local__icon" />
        <div class="c-first-run-local__text">
          <span :ref="(element) => holdName(part.id, element)" class="c-first-run-local__name"
            >{{ part.name }}<c-tooltip :target="names.get(part.id) ?? null" :text="part.name"
          /></span>
          <span class="c-first-run-local__line">{{ part.line }}</span>
          <c-progress
            v-if="part.fraction !== null"
            class="c-first-run-local__progress"
            :value="part.fraction"
            :label="w().web.pages.pSettings.firstRun.starter.downloading(null)"
          />
        </div>
        <div class="c-first-run-local__end">
          <template v-if="part.state === 'installed'">
            <c-icon name="check" class="c-first-run-local__ok" />
            <span class="c-first-run-local__figure">{{ w().common.installed }}</span>
          </template>
          <span v-else-if="part.state === 'queued'" class="c-first-run-local__figure">{{
            w().common.queued
          }}</span>
          <c-button
            v-else-if="part.state === 'failed'"
            compact
            quiet
            class="c-first-run-local__retry"
            :data-testid="`local-part-${part.id}-retry`"
            @click="$emit('retry', part.id)"
            >{{ w().web.entities.environment.retry }}</c-button
          >
          <span
            v-else-if="part.figure !== null"
            class="c-first-run-local__figure c-first-run-local__figure_num"
            >{{ part.figure }}</span
          >
        </div>
      </li>
    </ul>
    <p v-if="refusal !== null" class="c-first-run-local__note" data-testid="local-note">
      {{ refusal }}
    </p>
  </div>
</template>

<style lang="sass" scoped>
// the rows stand on hairlines, the first one's above: no box, no fill
.c-first-run-local__rows
  display: flex
  flex-direction: column
  margin: 0
  padding: 0
  list-style: none
  +hairline(top)

// [icon | text | end]: 12 between them, 12 above and below the row's content, the end cell at the right line
.c-first-run-local__row
  display: flex
  align-items: center
  gap: space(3)
  min-height: size(control-xl)
  padding: space(3) 0
  +hairline(bottom)

// the folder row is the folder's own cell, which takes the row's whole width
.c-first-run-local__folder
  flex: 1 1 0
  min-width: 0

.c-first-run-local__icon
  color: icon-ink(2)

// a row is two lines, name over its note, each cut with «…»: the icon, centred, stands beside both lines, so the text never starts a line of its own left of the window's one line
.c-first-run-local__text
  display: flex
  flex: 1 1 0
  flex-direction: column
  min-width: 0

.c-first-run-local__name
  +text(value)
  +truncate

// a description, not a name: it wraps to a second line where one does not fit
.c-first-run-local__line
  +text(label)
  overflow-wrap: anywhere

.c-first-run-local__progress
  margin-top: space(2)

.c-first-run-local__end
  display: flex
  flex: none
  align-items: center
  gap: space(2)
  margin-inline-start: auto
  color: icon-ink(2)

// a quiet button at the row's end: its own inset bleeds out, so its word ends on the right line
.c-first-run-local__retry
  margin-inline-end: calc(-1 * #{space(3)})

.c-first-run-local__figure
  +text(label)

.c-first-run-local__figure_num
  font-variant-numeric: tabular-nums

.c-first-run-local__ok
  color: signal(success)

.c-first-run-local__note
  margin: space(3) 0 0
  +text(label, 1)
</style>
