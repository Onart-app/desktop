<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed } from 'vue';

import { splitHere } from '../../lib/index.ts';
import CDivider from '../c-divider/index.vue';
import CHubFiles from '../c-hub-files/index.vue';
import CHubSection from '../c-hub-section/index.vue';

import type { HubFileRow } from '../c-hub-files/index.vue';

/** One group of file lines on a model page: «Кванти», «Зір», «Файли». */
export interface HubFileGroup {
  /** What `download` / `cancel` / `remove` name the group by. */
  key: string;
  title: string;
  /** How many there are in all (a repo's quants), said beside the title; none says nothing. */
  count?: number | undefined;
  /** The test prefix of the group's `c-hub-files`. */
  prefix: string;
  files: readonly HubFileRow[];
}

/**
 * `<c-hub-downloads test-prefix="llm" :groups="groups" @download="(group, path)" @cancel @remove />` — the file groups of a model page (an LLM's «Кванти» and
 * «Зір», a LoRA's «Файли») as `c-hub-files` lines in two parts. The files that are here stand first in «Завантажені», a block on the
 * main block's raised fill (`+page-block`), each deletable by its line's trash; the files not here follow, each group under its head (`c-hub-section`, with a
 * `meta` slot per group and the group's `count`). With a block above, the part below draws no hairline of its own: the block's bottom edge is its top, and the gap is the columns' top padding, so the vertical hairline between two columns runs up to the block. Two groups with files in a part stand side by side in two columns split by a vertical hairline (stacked on the phone, the
 * first group first); one group takes the full width. The page decides the lines; this splits them (`splitHere`) and passes the `controls` slot to each.
 * Test ids: `<test-prefix>-downloaded` (the block), `<test-prefix>-rest`, and the lines' own; `data-columns` on the part's body is the number of columns.
 */
const props = defineProps<{ testPrefix: string; groups: readonly HubFileGroup[] }>();
const emit = defineEmits<{
  download: [group: string, path: string];
  cancel: [group: string, path: string];
  remove: [group: string, path: string];
  reveal: [group: string, path: string];
  /** A press on a row that is a choice (`pickable`). */
  pick: [group: string, path: string];
}>();
defineSlots<{
  controls?: (props: { row: HubFileRow }) => unknown;
  meta?: (props: { group: HubFileGroup }) => unknown;
}>();

const parts = computed(() => splitHere(props.groups));

/** The listeners of a group's `c-hub-files`: each act names the group it came from. */
const on = (group: string) => ({
  download: (path: string) => emit('download', group, path),
  cancel: (path: string) => emit('cancel', group, path),
  remove: (path: string) => emit('remove', group, path),
  reveal: (path: string) => emit('reveal', group, path),
  pick: (path: string) => emit('pick', group, path),
});
</script>

<template>
  <div class="c-hub-downloads">
    <section
      v-if="parts.here.length > 0"
      class="c-hub-downloads__block"
      :class="{ 'c-hub-downloads__block_open': parts.rest.length > 0 }"
      :data-testid="`${testPrefix}-downloaded`"
    >
      <h4 class="c-hub-downloads__label">{{ w().web.shared.lib.hubWords.downloadedFiles }}</h4>
      <div
        class="c-hub-downloads__columns"
        :class="{ 'c-hub-downloads__columns_two': parts.here.length > 1 }"
        :data-columns="parts.here.length"
      >
        <div v-for="group in parts.here" :key="group.key" class="c-hub-downloads__column">
          <c-hub-files :test-prefix="group.prefix" :files="group.files" v-on="on(group.key)">
            <template #controls="{ row }"><slot name="controls" :row="row" /></template>
          </c-hub-files>
        </div>
      </div>
    </section>
    <div v-if="parts.rest.length > 0" :data-testid="`${testPrefix}-rest`">
      <c-divider v-if="parts.here.length === 0" />
      <div
        class="c-hub-downloads__columns"
        :class="{ 'c-hub-downloads__columns_two': parts.rest.length > 1 }"
        :data-columns="parts.rest.length"
      >
        <div
          v-for="group in parts.rest"
          :key="group.key"
          class="c-hub-downloads__column"
          :class="{ 'c-hub-downloads__column_below': parts.here.length > 0 }"
        >
          <c-hub-section :title="group.title" :count="group.count" :divider="false">
            <template v-if="$slots.meta" #meta><slot name="meta" :group="group" /></template>
            <c-hub-files :test-prefix="group.prefix" :files="group.files" v-on="on(group.key)">
              <template #controls="{ row }"><slot name="controls" :row="row" /></template>
            </c-hub-files>
          </c-hub-section>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="sass" scoped>
.c-hub-downloads
  display: flex
  flex-direction: column

// the block of the files that are here: the main block's look, the lines carry their own inset
.c-hub-downloads__block
  margin: space(3) 0
  +page-block
  padding-block: space(3)

// the part below starts at the block's bottom edge: the gap is the columns' padding
.c-hub-downloads__block_open
  margin-bottom: 0

.c-hub-downloads__column_below
  padding-top: space(3)

.c-hub-downloads__label
  margin: 0
  padding: 0 space(4)
  +text(label)

// two columns need the room of a row with its tags and both buttons, the name still readable: a narrower part stacks the groups
.c-hub-downloads__columns_two
  +cell-row(files-columns, 0)
</style>
