<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, toRef } from 'vue';

import { canCopyText, matchesNow, TOUCH_QUERY, useMediaQuery } from '../../../shared/lib/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';
import { frameInfoRows, importedRows, sourceRows } from '../frame-info.ts';
import CPreviewParts from '../c-preview-parts/index.vue';
import CPreviewRefs from '../c-preview-refs/index.vue';
import { useNamedReferences, useReferences } from '../use-references.ts';

import type { InfoNames } from '../../../entities/frame/index.ts';
import type { InfoRow } from '../frame-info.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/**
 * `<c-preview-meta :frame :names @copy @open @view-refs />` — the parameters of the preview's info panel: model, seed,
 * profile, size, steps, cfg, LoRA, and the turn as label | value rows in one grid, so
 * the columns line up (the label column always has the width of «Сила промту», so the values do not jump between frames). Every value has a copy icon at its right edge, which takes no room at rest and shows (the text giving way) while the row is hovered or focused (a touch screen has none: a tap on the value copies it); an empty value reads «немає» and has no icon. The seed's icon carries no keycap (the seed
 * has no key). The «Файл» value is one line that gives way in the middle (`start…_2048.png`), with the full name
 * in its tooltip. An imported picture has only the file, size, byte size and turn rows. A frame with references or a
 * parent ends the rows with «Референси»: round thumbnails, the parent one of them (`c-preview-refs`; the parent opens
 * with `open`, a reference with `view-refs`).
 */
const props = defineProps<{
  frame: Frame;
  /** Display names the model list gave, instead of ids. */
  names: InfoNames;
}>();
const emit = defineEmits<{
  /** `what` names the value for the toast, `value` is the text to copy. */
  copy: [what: string, value: string];
  /** The parent frame was picked. */
  open: [id: FrameId];
  /** A reference was picked: the ids of the references that can be shown and the index of this one. */
  viewRefs: [ids: FrameId[], index: number];
}>();

const rows = computed(() => [
  ...(props.frame.origin === 'imported'
    ? importedRows(props.frame)
    : frameInfoRows(props.frame, props.names)),
  // a frame in the trash whose project is gone says where it came from, as its tile’s tooltip does
  ...sourceRows(props.frame),
]);

/** The modifiers of a row's value cell: stacked lines, or an empty value in the tertiary tone. */
function valueClass(row: InfoRow): Record<string, boolean> {
  return {
    'c-preview-meta__value_stack': row.layout === 'stack',
    'c-preview-meta__value_parts': row.layout === 'inline' && row.values.length > 1,
    'c-preview-meta__value_none': row.copy === null,
  };
}

/** This page has a clipboard: with none there is nothing to copy to, so no copy icon and no tap. */
const copyable = canCopyText();
/** A finger copies by a tap on the row's value: no column of identical copy icons. */
const touch = useMediaQuery(TOUCH_QUERY);

/** A finger has no hover for the copy icon: a tap on the value itself copies it (a mouse selects text there). */
function tapCopy(row: InfoRow): void {
  if (copyable && row.copy !== null && matchesNow(TOUCH_QUERY)) {
    emit('copy', row.label.toLowerCase(), row.copy);
  }
}

const references = useReferences(toRef(props, 'frame'));
const namedReferences = useNamedReferences(toRef(props, 'frame'));
/** A row per named input the frame used, drawn as the references' row (no area, no base). */
const named = computed(() =>
  namedReferences.value.map((row) => ({ ...row, view: { ...row.view, mask: null } })),
);
</script>

<template>
  <dl class="c-preview-meta" data-testid="preview-meta">
    <div
      v-for="row in rows"
      :key="row.key"
      class="c-preview-meta__row"
      :data-testid="`preview-row-${row.key}`"
    >
      <dt class="c-preview-meta__key">{{ row.label }}</dt>
      <dd class="c-preview-meta__value" :class="valueClass(row)" @click="tapCopy(row)">
        <c-preview-parts :row="row" />
        <c-icon-button
          v-if="copyable && !touch && row.copy !== null"
          class="c-preview-meta__copy"
          icon="copy"
          :label="t().copy.row(row.label)"
          @click="emit('copy', row.label.toLowerCase(), row.copy)"
        />
      </dd>
    </div>
    <div
      v-for="row in named"
      :key="row.name"
      class="c-preview-meta__row"
      :data-testid="`preview-row-${row.name}`"
    >
      <dt class="c-preview-meta__key">{{ row.label }}</dt>
      <dd class="c-preview-meta__value c-preview-meta__value_refs">
        <c-preview-refs
          :view="row.view"
          @open="(id) => emit('open', id)"
          @view="(ids, index) => emit('viewRefs', ids, index)"
        />
      </dd>
    </div>
    <div v-if="references" class="c-preview-meta__row" data-testid="preview-row-refs">
      <dt class="c-preview-meta__key">{{ t().row.references }}</dt>
      <dd class="c-preview-meta__value c-preview-meta__value_refs">
        <c-preview-refs
          :view="references"
          @open="(id) => emit('open', id)"
          @view="(ids, index) => emit('viewRefs', ids, index)"
        />
      </dd>
    </div>
  </dl>
</template>

<style lang="sass" scoped>
// the first line of a label or a value sits in the copy icon's 32 px band
$key-inset: (size(icon-btn) - lh(1)) * .5
$value-inset: (size(icon-btn) - lh(2)) * .5

// the parameters: label | value, one grid so the columns line up; the copy icon lies at the value's right edge and takes no room until its row is hovered
.c-preview-meta
  display: grid
  grid-template-columns: max-content minmax(0, 1fr)
  column-gap: space(4)
  // the label and the value start on the same line; a long value grows downwards
  align-items: start

.c-preview-meta__row
  display: contents

.c-preview-meta__key
  padding-block: $key-inset
  +text(label)

// the label column is as wide as «Сила промту», the longest label, whatever rows are drawn: an unseen, zero-height copy of
// it in every label keeps the values at one x while ‹ › pages between a generated and an uploaded frame
.c-preview-meta__key::after
  content: 'Сила промту'
  display: block
  height: 0
  visibility: hidden
  overflow: hidden

.c-preview-meta__value
  position: relative
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(2)
  min-width: 0
  min-height: size(icon-btn)
  padding-block: $value-inset
  box-sizing: border-box
  +text(value)
  font-variant-numeric: tabular-nums
  overflow-wrap: anywhere

.c-preview-meta__value_stack
  flex-direction: column
  align-items: flex-start
  gap: 0

.c-preview-meta__value_none
  +tone(3)

// parts split by a hairline («Лід | 18.10, 14:21») keep 4 px around it: «Завантажено | 18.10, 14:21» is 3 px short of the
// 196 px value column with 8
.c-preview-meta__value_parts
  column-gap: space(1)

// the circles are 40 px in the viewer (`small`), taller than the 32 px band: no inset above or below them; the row has no copy icon, so the value takes
// that column too and a long line of circles keeps its room
.c-preview-meta__value_refs
  grid-column: 2 / -1
  padding-block: 0

// the copy icon of a row takes no room at rest: it lies at the value's right edge and shows with the hovered or focused row, where the value's text
// gives way to it (a transparent border of its width) and the icon steps into that border; a touch screen has none (the tap copies)
.c-preview-meta__copy
  position: absolute
  top: 0
  right: 0
  opacity: 0
  pointer-events: none

.c-preview-meta__row:focus-within .c-preview-meta__value
  border-inline-end: size(icon-btn) solid transparent
  .c-preview-meta__copy
    translate: 100% 0
    opacity: 1
    pointer-events: auto

+can-hover()
  .c-preview-meta__row:hover .c-preview-meta__value
    border-inline-end: size(icon-btn) solid transparent
    .c-preview-meta__copy
      translate: 100% 0
      opacity: 1
      pointer-events: auto
</style>
