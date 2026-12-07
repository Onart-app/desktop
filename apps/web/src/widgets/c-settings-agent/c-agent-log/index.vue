<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { useEndReached } from '../../../shared/lib/index.ts';
import { CEmptyState, CSegmented } from '../../../shared/ui/index.ts';
import {
  LOG_FILTERS,
  LOG_HEAD,
  agentName,
  callTime,
  channelWord,
  outcomeWord,
  visibleCalls,
} from '../agent-view.ts';

import CAgentHead from '../c-agent-head/index.vue';

import type { LogFilter } from '../agent-view.ts';
import type { AgentCall } from '@onart/contracts';

/**
 * `<c-agent-log :calls="calls" :more="hasNextPage" @more="…" />` — the «Журнал» group of the «Агент» section: what the
 * agents called, newest first, one 32 px row per call on ONE set of column tracks (time | agent | door | action | outcome: the list
 * is the grid and each row a subgrid of it, so «MCP» / «CLI» and the actions line up from row to row). The agent cell shows the
 * name without its `agent:` prefix and nothing for the default authors (the door column already says MCP | CLI); the outcome is
 * «ок» in the tertiary tone or an error in words in the secondary. The list is ten rows high and scrolls inside, and a segmented
 * choice in its head (`c-agent-head`: the title, a description, the filter at the right) narrows it to the calls that failed. Without rows it is `c-empty-state` (the terminal's picture, large, over a few
 * words). Older rows come as the list is scrolled to its end (a marker watched by an observer: `@more`; no button).
 * It is a group of the `c-page` it stands in (a page item: the page draws the hairline above it); the parent keeps the rows live.
 */
const t = () => w().web.widgets.cSettingsAgent;
defineOptions({ pageItem: true });
const props = defineProps<{
  calls: readonly AgentCall[];
  /** Older rows are kept: the end marker is drawn and asks for them. */
  more: boolean;
  /** The next page is on its way. */
  loading?: boolean;
}>();
const emit = defineEmits<{ more: [] }>();

const filter = ref<LogFilter>('all');
const shown = computed(() => visibleCalls(props.calls, filter.value));

const end = ref<HTMLElement | null>(null);
useEndReached(
  end,
  () => [props.calls.length, props.more, props.loading],
  () => {
    if (props.more && props.loading !== true) {
      emit('more');
    }
  },
);
</script>

<template>
  <div class="c-agent-log" data-testid="agent-log">
    <c-agent-head :title="LOG_HEAD.title" :description="LOG_HEAD.description">
      <c-segmented
        v-if="calls.length > 0"
        v-model="filter"
        :options="LOG_FILTERS"
        :label="t().log.filterLabel"
        data-testid="agent-log-filter"
      />
    </c-agent-head>
    <c-empty-state
      v-if="shown.length === 0"
      icon="terminal"
      :text="calls.length === 0 ? t().log.noCalls : t().log.noErrors"
      data-testid="agent-log-empty"
    />
    <ul v-else class="c-agent-log__list">
      <li
        v-for="call in shown"
        :key="call.seq"
        class="c-agent-log__row"
        :data-seq="call.seq"
        data-testid="agent-call"
      >
        <span class="c-agent-log__time" data-testid="agent-call-time">{{
          callTime(call.startedAt)
        }}</span>
        <span class="c-agent-log__agent" data-testid="agent-call-agent">{{
          agentName(call.agent)
        }}</span>
        <span class="c-agent-log__channel" data-testid="agent-call-channel">{{
          channelWord(call.channel)
        }}</span>
        <span class="c-agent-log__action" data-testid="agent-call-action">{{ call.action }}</span>
        <span
          class="c-agent-log__outcome"
          :class="{ 'c-agent-log__outcome_error': call.outcome !== 'ok' }"
          data-testid="agent-call-outcome"
          >{{ outcomeWord(call.outcome) }}</span
        >
      </li>
      <li v-if="more" ref="end" class="c-agent-log__end" data-testid="agent-log-end"></li>
    </ul>
    <div
      v-if="more && shown.length === 0"
      ref="end"
      class="c-agent-log__end"
      data-testid="agent-log-end"
    ></div>
  </div>
</template>

<style lang="sass" scoped>
.c-agent-log
  display: flex
  flex-direction: column
  +page-padding-bottom

// ONE set of tracks for every row (each row is a subgrid of it): time | agent | door | action | outcome. The agent and the action
// share what is left and are cut with an ellipsis; the door and the outcome are as wide as their widest word in any row. The list
// grows inside the page's one scroll (the end marker asks for older rows as that scroll nears it), never in a scroll of its own
.c-agent-log__list
  display: grid
  grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1.4fr) auto
  column-gap: space(3)
  margin: 0
  +page-padding
  padding-block: 0
  list-style: none
  // on the phone the rows are two lines each, in a column
  +phone
    display: flex
    flex-direction: column

// on the phone a row is two lines: the call's whole name, then when, who, by which door and how it ended (the name is never cut to «environment.…»)
.c-agent-log__row
  display: grid
  grid-column: 1 / -1
  grid-template-columns: subgrid
  align-items: center
  height: size(menu-row)
  +text(label, 2)
  +phone
    grid-column: auto
    grid-template-columns: auto minmax(0, 1fr) auto auto
    grid-template-areas: 'action action action action' 'time agent channel outcome'
    column-gap: space(3)
    row-gap: space(1)
    height: auto
    padding: space(2) 0

.c-agent-log__time
  font-variant-numeric: tabular-nums
  +tone(3)
  +phone
    grid-area: time

.c-agent-log__agent
  +truncate
  +tone(1)
  +phone
    grid-area: agent

.c-agent-log__channel
  +text(hint)
  +phone
    grid-area: channel

.c-agent-log__action
  +truncate
  +phone
    grid-area: action
    white-space: normal
    overflow-wrap: anywhere

.c-agent-log__outcome
  text-align: right
  +tone(3)
  +phone
    grid-area: outcome

.c-agent-log__outcome_error
  +tone(2)

// the marker the observer watches, after the last row (inside the scrolling list, so its end is the list's end)
.c-agent-log__end
  grid-column: 1 / -1
  height: size(hairline)
</style>
