<script setup lang="ts">
import { ref } from 'vue';

import { PHONE_QUERY, useMediaQuery } from '../../lib/index.ts';
import CFacts from '../c-facts/index.vue';
import CTooltip from '../c-tooltip/index.vue';

/**
 * `<c-setting-row title="Доступ з інших пристроїв" description="Відкривається з будь-якої мережі"><c-switch … /></c-setting-row>` — the row of a setting
 * that is on or off: the title (the cell label's role) with a one-line description under it (cut on the PC, wrapped on the phone) in the
 * tertiary tone on the left, and the control in the trailing slot (the default slot, normally a `c-switch`), centred against
 * the two lines. The `note` slot is the setting's state («Лише цей ПК», «Працює», a failure): it stands between the text and the
 * control, centred on the control vertically (whether the description is one line or wraps) and never wraps; a long one is cut at 40 % of the
 * row, so the title and the description keep the rest. The row keeps ONE height in every state; with no note it takes no room.
 * `facts` is a description of several short facts («Версія 0.7.8» | «остання, перевірено 14:20») split by thin hairlines, never dots; it takes the place of `description`
 * and wraps on the phone like it.
 * `value` makes it the FACT row, the one read form of every setting on a device that cannot change it: the title and the value
 * on one line (the cell's value look, 14/600), the controls and the note gone, and no description line unless the setting has one. The
 * words that qualify the value go to `hint`, its tooltip. This is the only owner of that look, so no section styles its own.
 * `titleId` is the id of the title, for the control's `aria-labelledby`. The row has the cells' padding and hover-free look;
 * the parent splits rows by `c-divider` and places the block.
 */
defineProps<{
  title: string;
  /** One short line saying what the setting does. */
  description?: string | undefined;
  /** The description as short facts split by hairlines (instead of `description`). */
  facts?: readonly string[] | undefined;
  /** The id given to the title element, so a control can name itself by it. */
  titleId?: string | undefined;
  /** The setting's value as a fact: the row is the fact row and the slots are not drawn. */
  value?: string | undefined;
  /** The value's tooltip: what qualifies it (never a line of the row). */
  hint?: string | undefined;
}>();

const valueEl = ref<HTMLElement | null>(null);
const phone = useMediaQuery(PHONE_QUERY);
</script>

<template>
  <div class="c-setting-row">
    <div class="c-setting-row__text">
      <span :id="titleId" class="c-setting-row__title">{{ title }}</span>
      <div v-if="description || facts || value === undefined" class="c-setting-row__sub">
        <c-facts v-if="facts" :parts="facts" :wrap="phone" class="c-setting-row__facts" />
        <span v-else-if="description" class="c-setting-row__description">{{ description }}</span>
      </div>
    </div>
    <template v-if="value !== undefined">
      <span ref="valueEl" class="c-setting-row__value" data-testid="setting-fact"
        >{{ value }}<c-tooltip v-if="hint" :target="valueEl" :text="hint"
      /></span>
    </template>
    <template v-else>
      <span v-if="$slots.note" class="c-setting-row__note"><slot name="note" /></span>
      <div class="c-setting-row__control"><slot /></div>
    </template>
  </div>
</template>

<style lang="sass" scoped>
// the text column and the control, the control centred against both lines
.c-setting-row
  display: flex
  align-items: center
  gap: space(3)
  min-height: size(cell-min-h)
  +page-padding

.c-setting-row__text
  display: flex
  flex: 1
  flex-direction: column
  gap: space(1)
  min-width: 0

.c-setting-row__title
  +text(label)

// the description line: one cut line on the PC, so the row is the same height off, on or pending
.c-setting-row__sub
  min-width: 0
  min-height: lh(1)

.c-setting-row__description
  display: block
  min-width: 0
  +text(hint)
  +truncate
  // on the phone the description takes the lines it needs: a narrow screen cuts nothing the user has to read
  +phone
    overflow: visible
    text-overflow: clip
    white-space: normal

// the description as facts: the facts' own flex line in the description's look (its longest fact gives way, cut with «…»)
.c-setting-row__facts
  +text(hint)

// the state stands in the row's own centre line, level with the control, whatever the text column's height
.c-setting-row__note
  flex: 0 1 auto
  min-width: 0
  max-width: size(setting-note-max-w)
  text-align: right
  +text(label, 3)
  +truncate
  // a slot with nothing in it (the state is none now) takes no room and no gap
  &:empty
    display: none

// the fact: the cell's value look, level with the title when the row has no description
.c-setting-row__value
  flex: none
  max-width: size(setting-note-max-w)
  text-align: right
  +text(value)
  +truncate

.c-setting-row__control
  display: flex
  flex: none
  align-items: center
</style>
