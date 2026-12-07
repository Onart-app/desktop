<script setup lang="ts">
import { ref } from 'vue';

import CColorTile from '../c-color-tile/index.vue';
import CFacts from '../c-facts/index.vue';
import CHubAction from '../c-hub-action/index.vue';
import CNoteLine from '../c-note-line/index.vue';
import CProgress from '../c-progress/index.vue';
import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';

import type { SlotView } from '../../lib/index.ts';
import type { IconName } from '../icons/registry.ts';
import type { StarterProgress } from './starter-row.ts';
import type { WorkspaceColor } from '@onart/contracts';

/**
 * `<c-starter-row tile="orange" icon="image" :title :facts :license :state :caption :progress :note @download @cancel />` — one of the first run's two starter models as a row: a coloured tile with the
 * kind's icon (images warm, the assistant cool), the model's name, its facts split by hairlines and the licence icon after them (its tooltip says the licence and what it allows), and on the right the
 * catalog's own download button (`c-hub-action`, whose caption is the parent's: the size before a download, «Встановлено» once it is here). While the model downloads a line under the row (`note`: the part being fetched) tells
 * how many bytes are here and the percent, over a bar; a refusal stands under the row as one fact line. The parent decides what the row is and what a press does; the row only draws it.
 */
const props = defineProps<{
  tile: WorkspaceColor;
  icon: IconName;
  title: string;
  facts: readonly string[];
  /** The licence tooltip («Ліцензія: …»); null draws no icon. */
  license: string | null;
  /** The name's tooltip (why this model stands in the place of the catalog's own pick); absent: none. */
  hint?: string | undefined;
  state: SlotView;
  /** What the button says: the size, the running word, «Встановлено». */
  caption: string;
  progress: StarterProgress | null;
  /** The line's left side while it downloads: «Завантаження: кодувальник тексту». */
  note: string;
  refusal: string | null;
  testPrefix: string;
}>();
defineEmits<{ download: []; cancel: [] }>();

const licenseEl = ref<HTMLElement | null>(null);
const titleEl = ref<HTMLElement | null>(null);
</script>

<template>
  <div class="c-starter-row" :data-testid="props.testPrefix">
    <div class="c-starter-row__main">
      <c-color-tile class="c-starter-row__tile" :color="tile" :icon="icon" />
      <div class="c-starter-row__text">
        <span ref="titleEl" class="c-starter-row__title"
          >{{ title }}<c-tooltip v-if="hint" :target="titleEl" :text="hint"
        /></span>
        <c-facts :parts="facts" wrap class="c-starter-row__facts" />
        <span
          v-if="license !== null"
          ref="licenseEl"
          class="c-starter-row__license"
          :data-testid="`${testPrefix}-license`"
        >
          <c-icon name="license" />
          <c-tooltip :target="licenseEl" :text="license" />
        </span>
      </div>
      <span class="c-starter-row__action">
        <c-hub-action
          :test-prefix="testPrefix"
          :action="state.action"
          :label="state.label"
          :caption="caption"
          :running="state.running"
          :hint="state.title"
          :refused="state.refused"
          @download="$emit('download')"
          @cancel="$emit('cancel')"
        />
      </span>
    </div>
    <div v-if="progress !== null" class="c-starter-row__progress">
      <c-progress :value="progress.fraction" :label="note" />
      <span class="c-starter-row__progress-line" :data-testid="`${testPrefix}-progress`">
        <span class="c-starter-row__progress-part">{{ note }}</span>
        <c-facts
          class="c-starter-row__progress-facts"
          :parts="[progress.amount, progress.percent]"
        />
      </span>
    </div>
    <c-note-line v-if="refusal !== null" role="status" :data-testid="`${testPrefix}-refusal`">{{
      refusal
    }}</c-note-line>
  </div>
</template>

<style lang="sass" scoped>
.c-starter-row
  display: flex
  flex-direction: column
  gap: space(2)
  min-width: 0
  +page-padding

// the tile, the text and the download stand on one line, the button centred against both text lines; on the phone the download drops under the text, at the right
.c-starter-row__main
  display: grid
  grid-template-areas: 'tile text action'
  grid-template-columns: auto 1fr auto
  align-items: center
  gap: space(3)
  min-height: size(cell-min-h)
  +phone
    grid-template-areas: 'tile text' 'tile action'
    grid-template-columns: auto 1fr

.c-starter-row__tile
  grid-area: tile
  align-self: start

.c-starter-row__action
  grid-area: action
  justify-self: end

// the name over the facts with the licence icon after them; on the phone the facts take the whole second line and the icon moves up beside the name
.c-starter-row__text
  display: grid
  grid-area: text
  grid-template-areas: 'title title' 'facts license'
  grid-template-columns: auto 1fr
  column-gap: space(2)
  row-gap: space(1)
  align-items: center
  min-width: 0
  +phone
    grid-template-areas: 'title license' 'facts facts'
    grid-template-columns: 1fr auto

.c-starter-row__title
  grid-area: title
  +text(label)
  +truncate

.c-starter-row__facts
  grid-area: facts
  min-width: 0
  +text(hint)

.c-starter-row__license
  grid-area: license
  display: inline-flex
  color: icon-ink(2)

// under the text column: the bar and the line that tells what is being fetched
.c-starter-row__progress
  display: flex
  flex-direction: column
  gap: space(1)

// the part on the left, the bytes and the percent on the right; on the phone they wrap to two lines rather than cut a figure
.c-starter-row__progress-line
  display: flex
  flex-wrap: wrap
  align-items: center
  justify-content: space-between
  gap: space(1) space(3)
  +text(hint)

.c-starter-row__progress-part
  min-width: 0

.c-starter-row__progress-facts
  flex: none
</style>
