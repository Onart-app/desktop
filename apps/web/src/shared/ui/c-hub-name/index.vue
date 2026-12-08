<script setup lang="ts">
import { ref } from 'vue';

import CTooltip from '../c-tooltip/index.vue';

/**
 * `<c-hub-name test-prefix="llm" id="owner/repo" name="Qwen3.5-4B" title="owner/repo" @open />` — the name of a catalog's card
 * (`c-catalog-card`): a button, the row's one focus stop (the whole row opens on a press, the button is for the keyboard). It carries the
 * attribute `data-<test-prefix>-row="<id>"` (where focus returns after the card closes) and the test id `<test-prefix>-name`; the press does not
 * reach the row. It is its own root, so the row places it with a class on this node; the name is truncated. The card on a model's page has no name
 * at all (the page's head says it), so it does not draw this. `title` is a `c-tooltip` (a finger's long press shows it, unless
 * `noLongPress`: the card around the name has a long press of its own, a menu).
 */
const props = defineProps<{
  testPrefix: string;
  /** The row's key: what `open` says and the attribute holds. */
  id: string;
  name: string;
  /** The hover (the repo's full name). */
  title?: string | undefined;
  /** The card's long press has a job (its menu): a finger's long press on the name shows no hint. */
  noLongPress?: boolean | undefined;
}>();
const emit = defineEmits<{ open: [id: string] }>();

const rowAttr = `data-${props.testPrefix}-row`;
const host = ref<HTMLElement | null>(null);
</script>

<template>
  <button
    ref="host"
    class="c-hub-name"
    type="button"
    :[rowAttr]="id"
    :data-testid="`${testPrefix}-name`"
    data-cut-ok="a catalog card's name ends in an ellipsis, its whole id in the tooltip"
    @click.stop="emit('open', id)"
  >
    {{ name }}
    <c-tooltip :target="host" :text="title ?? ''" :no-long-press="noLongPress" />
  </button>
</template>

<style lang="sass" scoped>
.c-hub-name
  min-width: 0
  padding: 0
  text-align: left
  +text(value)
  +truncate
</style>
