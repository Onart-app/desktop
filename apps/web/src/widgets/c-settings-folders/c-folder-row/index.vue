<script setup lang="ts">
import { computed } from 'vue';

import { focusLeft, isEnter, shellBridge } from '../../../shared/lib/index.ts';
import { CField, CPathButtons } from '../../../shared/ui/index.ts';
import CFolderNotes from '../c-folder-notes/index.vue';
import { belowKinds } from '../folders-view.ts';

import type { FolderKey, Notes } from '../folders-view.ts';

/**
 * `<c-folder-row v-model="draft" folder="gallery" label="Галерея" :placeholder="…" :notes="…" @commit @pick … />` — one
 * folder of the «Теки» section: a full-width `c-field cell` whose value is the configured path (unset, the
 * path in force shows as the tertiary placeholder). {@link CFolderNotes} puts the one-line states (the engine's facts, a
 * refusal) on the cell's label line and the rare multi-line ones (the folder choice, the move) under the value, inside the row,
 * which then grows; nothing is reserved. A commit is
 * `focusout` of the cell (focus moving to its own pick button, or the window losing focus, is not one) or Enter; Esc is the parent's (it takes the edit,
 * a refusal or the choice back and keeps the page open). The trailing buttons are `c-path-buttons`: «open» (a folder with an eye) shows the folder in Explorer, always on this PC; «change» (a folder with a gear)
 * picks another in the app's folder dialog and exists only with the Electron shell's bridge (`shellBridge()`, read when the row draws). `readonly` (a folder while it
 * moves) shows the value without editing, ×, or the buttons. The parent places it.
 */
const props = defineProps<{
  folder: FolderKey;
  label: string;
  /** The folder in force, shown while the field is empty. */
  placeholder: string;
  /** The folder in force, which «open» shows (empty while the studio has not said). */
  path: string;
  readonly: boolean;
  notes: Notes;
}>();
const draft = defineModel<string>({ required: true });
/** A state sits under the value: the cell gives up its bottom padding to it, so the row keeps its 10 px under the last line. */
const open = computed(() => belowKinds.has(props.notes.kind));
const emit = defineEmits<{
  commit: [];
  pick: [];
  escape: [event: KeyboardEvent];
  move: [];
  'only-new': [];
  retry: [];
  cancel: [];
}>();

/** Focus leaving the cell commits; moving to the pick button inside it does not. */
function onFocusOut(event: FocusEvent): void {
  if (focusLeft(event)) {
    emit('commit');
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (isEnter(event) && event.target instanceof HTMLInputElement) {
    event.target.blur();
  }
}
</script>

<template>
  <div class="c-folder-row" :data-testid="`folder-${folder}`" @keydown.esc="emit('escape', $event)">
    <c-field
      v-model="draft"
      class="c-folder-row__field"
      :class="{ 'c-folder-row__field_open': open }"
      cell
      muted
      :label="label"
      :placeholder="placeholder"
      :actions="!readonly"
      :readonly="readonly"
      :data-folder-field="folder"
      :data-testid="`folder-${folder}-field`"
      @focusout="onFocusOut"
      @keydown="onKeydown"
    >
      <template #facts>
        <c-folder-notes :notes="notes" interactive placement="line" />
      </template>
      <template v-if="!readonly" #trailing>
        <c-path-buttons
          :path="path"
          :change="shellBridge() !== undefined"
          :test-id="`folder-${folder}`"
          @change="emit('pick')"
        />
      </template>
    </c-field>
    <c-folder-notes
      :notes="notes"
      interactive
      placement="below"
      @move="emit('move')"
      @only-new="emit('only-new')"
      @retry="emit('retry')"
      @cancel="emit('cancel')"
    />
  </div>
</template>

<style lang="sass" scoped>
// the field and what stands under its value: 4 px apart
.c-folder-row
  display: flex
  flex-direction: column
  gap: space(1)

.c-folder-row__field_open
  padding-bottom: 0

// the folder in force reads in the one tone of a path whether the user set it or left the default: the placeholder takes the value's look
.c-folder-row__field :deep(.c-field__input::placeholder)
  +text(value, 2)
</style>
