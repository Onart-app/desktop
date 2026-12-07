<script setup lang="ts">
import { computed, ref } from 'vue';

import { CTooltip } from '../../../shared/ui/index.ts';
import CFolderNotes from '../c-folder-notes/index.vue';
import { belowKinds } from '../folders-view.ts';

import type { FolderKey, Notes } from '../folders-view.ts';

/**
 * `<c-folder-fact folder="gallery" label="Галерея" :value="…" :title="…" :notes="…" />` — one folder of the
 * «Теки» section as a fact, for a device that cannot edit (a guest on the network): the same cell as the
 * other read-only sections' — the label over the value (12/500 over 14/600), the path cut in the middle by the parent. The label never outshines
 * the value (ui-look): it is tertiary, the value is the cell's value look for all three folders (a read form shows no difference the user could not explain); the
 * full path is the value's hover text. {@link CFolderNotes} puts the one-line states on the label line and the multi-line
 * ones (no buttons) under the value, inside the row, which then grows. No hover tint or focus: it is a fact, not a control.
 * The parent places it.
 */
const props = defineProps<{
  folder: FolderKey;
  label: string;
  /** The path as shown, already cut for a narrow line. */
  value: string;
  /** The whole path, for the value's hover text. */
  title: string;
  notes: Notes;
}>();
/** A state sits under the value: the cell gives up its bottom padding to it, so the row keeps its 10 px under the last line. */
const open = computed(() => belowKinds.has(props.notes.kind));
const valueEl = ref<HTMLElement | null>(null);
</script>

<template>
  <div class="c-folder-fact" :data-testid="`folder-${folder}`">
    <div
      class="c-folder-fact__cell"
      :class="{ 'c-folder-fact__cell_open': open }"
      data-testid="folder-fact"
    >
      <div class="c-folder-fact__heading">
        <span class="c-folder-fact__label" data-part>{{ label }}</span>
        <span class="c-folder-fact__note">
          <c-folder-notes :notes="notes" :interactive="false" placement="line" />
        </span>
      </div>
      <span ref="valueEl" class="c-folder-fact__value" data-part
        >{{ value }}<c-tooltip :target="valueEl" :text="title"
      /></span>
    </div>
    <c-folder-notes :notes="notes" :interactive="false" placement="below" />
  </div>
</template>

<style lang="sass" scoped>
// the fact and what stands under its value: 4 px apart
.c-folder-fact
  display: flex
  flex-direction: column
  gap: space(1)

// the label over the value, as every read-only cell of the settings: the page's insets above the label and below the value
.c-folder-fact__cell
  display: flex
  flex-direction: column
  gap: space(1)
  min-width: 0
  min-height: size(cell-min-h)
  +page-padding

// a state under the value: the cell gives up its bottom padding to it
.c-folder-fact__cell_open
  padding-bottom: 0

.c-folder-fact__heading
  display: flex
  align-items: center
  min-width: 0

// the label never outshines the value
.c-folder-fact__label
  flex: none
  +text(label)

// a one-line note on the label line, right-aligned
.c-folder-fact__note
  +cell-facts

.c-folder-fact__value
  +text(value)
  +truncate
</style>
