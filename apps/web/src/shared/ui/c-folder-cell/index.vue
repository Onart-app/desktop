<script setup lang="ts">
/**
 * `<c-folder-cell label="Моделі й рушії" :path="folder" facts="Вільно 186,4GB"><template #trailing>…</template><template #note>…</template></c-folder-cell>` —
 * a folder as a read-only cell, in the form of the «Теки» rows: the label with its facts at the label line's right end (`+cell-facts`), the
 * path under it read whole (it wraps, never cut), one trailing slot at the value line's end for the 32 px button that changes it, and under
 * the path the `note` slot (a refusal, as a `c-note-line`). It sets no inset and no hairline: the row it stands in does. The parent places it;
 * attributes (test ids) land on the cell.
 */
defineProps<{
  label: string;
  /** The folder, shown whole. */
  path: string;
  /** What is known of the folder, at the label line's end (the room on its drive); none draws nothing. */
  facts?: string | null | undefined;
}>();
</script>

<template>
  <div class="c-folder-cell">
    <div class="c-folder-cell__head">
      <span class="c-folder-cell__label">{{ label }}</span>
      <span v-if="facts" class="c-folder-cell__facts">{{ facts }}</span>
    </div>
    <span class="c-folder-cell__path">{{ path }}</span>
    <span v-if="$slots.trailing" class="c-folder-cell__trailing"><slot name="trailing" /></span>
    <div v-if="$slots.note" class="c-folder-cell__note"><slot name="note" /></div>
  </div>
</template>

<style lang="sass" scoped>
// the cell's grid ('label' over 'value trailing' over 'note'): 4 between its lines, 8 between the value and its button
.c-folder-cell
  display: grid
  grid-template-columns: minmax(0, 1fr) auto
  grid-template-areas: 'head head' 'value trailing' 'note note'
  column-gap: space(2)
  row-gap: space(1)

// the label and its facts wrap together, the facts at the right end (the cell's label line)
.c-folder-cell__head
  display: flex
  grid-area: head
  flex-wrap: wrap
  align-items: center
  min-width: 0

.c-folder-cell__label
  +text(label)

.c-folder-cell__facts
  +cell-facts
  font-variant-numeric: tabular-nums

// a path is read whole: it wraps where it does not fit, never cut
.c-folder-cell__path
  grid-area: value
  min-width: 0
  +text(value, 2)
  overflow-wrap: anywhere

// the 32 px button overhangs the value line, as a cell's trailing slot
.c-folder-cell__trailing
  +cell-button-slot
  align-self: start

.c-folder-cell__note
  grid-area: note
</style>
