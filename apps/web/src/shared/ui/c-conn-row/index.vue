<script setup lang="ts">
import { computed, ref } from 'vue';

import CFacts from '../c-facts/index.vue';
import CIcon from '../icons/c-icon/index.vue';
import CProviderLogo from '../c-provider-logo/index.vue';
import CTooltip from '../c-tooltip/index.vue';

import { CONN_MARKS } from './conn-state.ts';

import type { BrandMark } from '../c-provider-logo/brand-mark.ts';
import type { ConnState } from './conn-state.ts';
import type { ComponentPublicInstance } from 'vue';

/**
 * `<c-conn-row name="fal.ai" mark="fal" :facts="['14 моделей', 'від $0.003 за кадр']" state="in-use" state-tip="…" @open />` — one connection as
 * a row, the one form of every connection the studio has (an image service, a protocol's host, an assistant's server; the first run's
 * servers step takes it too): [its logo | its name over its facts | the state mark | the way in]. The whole row is the press that opens the
 * connection's page; `readOnly` draws it as a fact (no press, no chevron). With `end` the row is no press: its end cell is a check and the
 * word given («Підключено»). The logo is content (a provider's own, or the protocol's initial for a host of the person's own); the facts say
 * what it gives (its models, its price, the assistant's model) or, for a refused or silent one, only why; the mark's tooltip and accessible
 * name are `stateTip`. Test ids: `conn-<testId>`, `conn-<testId>-state` (with `data-state`).
 */
const props = defineProps<{
  name: string;
  mark: BrandMark;
  facts: readonly string[];
  state?: ConnState | undefined;
  /** What the state mark says (its tooltip and accessible name). */
  stateTip?: string | undefined;
  readOnly?: boolean;
  /** A row that is no press: its end cell is a check and these words. */
  end?: string | undefined;
  testId: string;
}>();
defineEmits<{ open: [] }>();

const markEl = ref<HTMLElement | null>(null);
const shown = computed(() => (props.state === undefined ? undefined : CONN_MARKS[props.state]));
const pressable = computed(() => props.end === undefined);
// a provider with no logo file draws its initial on a tile: the letter stands centred on it, the tile on the row's left line
const logo = ref<ComponentPublicInstance | null>(null);
const INITIAL_EDGE =
  'a provider’s initial is a letter centred on its tile: the tile stands on the left line';
const initialEdge = computed(() =>
  (logo.value?.$el as HTMLElement | undefined)?.dataset.drawn === 'initial'
    ? INITIAL_EDGE
    : undefined,
);
</script>

<template>
  <component
    :is="pressable ? 'button' : 'div'"
    :type="pressable ? 'button' : undefined"
    class="c-conn-row"
    :class="{ 'c-conn-row_press': pressable }"
    :disabled="pressable ? readOnly : undefined"
    :data-testid="`conn-${testId}`"
    :data-edge-free="initialEdge"
    @click="pressable && !readOnly && $emit('open')"
  >
    <c-provider-logo ref="logo" class="c-conn-row__logo" :provider="mark" :tip="false" />
    <span class="c-conn-row__text">
      <span class="c-conn-row__name">{{ name }}</span>
      <c-facts class="c-conn-row__facts" :parts="facts" fit />
    </span>
    <span
      v-if="shown !== undefined"
      ref="markEl"
      class="c-conn-row__mark"
      :class="`c-conn-row__mark_${shown.tone}`"
      :aria-label="stateTip"
      :data-testid="`conn-${testId}-state`"
      :data-state="state"
    >
      <c-icon :name="shown.icon" />
      <c-tooltip v-if="stateTip !== undefined" :target="markEl" :text="stateTip" />
    </span>
    <span v-if="end !== undefined" class="c-conn-row__end"><c-icon name="check" />{{ end }}</span>
    <c-icon v-else-if="!readOnly" class="c-conn-row__way" name="chevron-right" />
  </component>
</template>

<style lang="sass" scoped>
// [logo | name over facts | state | way in]: the row's height is the cells', the page's side inset is the row's, the name and its facts 4 apart
.c-conn-row
  display: grid
  grid-template-columns: size(icon) minmax(0, 1fr) auto auto
  grid-template-areas: 'logo text mark way'
  align-items: center
  column-gap: space(3)
  width: 100%
  min-height: size(cell-min-h)
  text-align: left
  +page-padding

.c-conn-row_press
  +can-hover
    &:hover:not(:disabled)
      background: var(--row-hover)

.c-conn-row__logo
  grid-area: logo

.c-conn-row__text
  grid-area: text
  display: flex
  flex-direction: column
  gap: space(1)
  min-width: 0

.c-conn-row__name
  min-width: 0
  +text(value)
  +truncate

.c-conn-row__facts
  min-width: 0
  +text(hint)

.c-conn-row__mark
  grid-area: mark
  display: inline-flex

.c-conn-row__mark_on
  +tone(1, icon)

.c-conn-row__mark_quiet
  +tone(2, icon)

.c-conn-row__mark_bad
  +alert-icon

.c-conn-row__way
  grid-area: way
  +tone(2, icon)

// the end of a row that is no press: a check and its word, the success tone (green may colour text)
.c-conn-row__end
  grid-area: way
  display: inline-flex
  align-items: center
  gap: space(1)
  +text(label)
  color: signal(success)
  white-space: nowrap

.c-conn-row__end .c-icon
  width: size(icon-sm)
  height: size(icon-sm)
</style>
