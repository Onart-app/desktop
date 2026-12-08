<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { PHONE_QUERY, useMediaQuery } from '../../../shared/lib/index.ts';
import { computed } from 'vue';

import { CFacts, CIconButton, CSettingRow, CSwitch } from '../../../shared/ui/index.ts';

import type { AgentNote } from '../agent-view.ts';

/**
 * `<c-agent-switch :on="on" :note="note" @pick="…" />` — the first group of the «Агент» section: a `c-setting-row` «MCP-сервер»
 * with its one-line description and a `c-switch` in the trailing slot. The server's state stays where the section always had it,
 * on the description's line, right-aligned in the text column (the row keeps its two lines whatever the state, and «Мережа»'s notes sit
 * there too): «Запускається», «Працює» with the lit dot, or a failure a tone up with `role="alert"`. Nothing is drawn or reserved for
 * an empty note. After a failure a `retry` icon button «Спробувати знову» stands before the switch (`@retry`: `agent.retry`). `readonly` (another device, where `settings.set` is not allowed) draws the setting row's fact in their place: one value cell, the server's state («Працює») or the switch's value. `title`, `description` and `testid` rename the row, so «Обслуговування» uses the same row with no state (`note` absent).
 * The parent places it.
 */
const t = () => w().web.widgets.cSettingsAgent;
const props = withDefaults(
  defineProps<{
    on: boolean;
    /** The state on the description's line; absent: nothing is drawn (a switch with no state of its own). */
    note?: AgentNote | undefined;
    readonly?: boolean;
    /** A retry is running: the button is disabled. */
    retrying?: boolean;
    /** The row's title and its accessible name (the MCP server's by default). */
    title?: string | undefined;
    description?: string | undefined;
    /** The row's `data-testid`; its parts are `<testid>-control` and `<testid>-fact`. */
    testid?: string;
  }>(),
  {
    note: undefined,
    title: undefined,
    description: undefined,
    testid: 'agent-switch',
  },
);
defineEmits<{ pick: [on: boolean]; retry: [] }>();
// on the phone the note's facts take the lines they need: a narrow row cuts no word of the reason
const phone = useMediaQuery(PHONE_QUERY);

/** The one value cell of the read form: the server's state while it has one («Працює», «Запускається»), else the switch's «Увімкнено» / «Вимкнено»; the rest of a failure's words is its tooltip. */
const fact = computed(() => {
  const [first, ...rest] = props.note?.parts ?? [];
  return first === undefined
    ? { value: w().common.onOffWord(props.on), hint: undefined }
    : { value: first, hint: rest.length === 0 ? undefined : rest.join(' | ') };
});
</script>

<template>
  <c-setting-row
    class="c-agent-switch"
    :title="title ?? t().mcp.title"
    :description="description ?? t().mcp.description"
    :value="readonly ? fact.value : undefined"
    :hint="readonly ? fact.hint : undefined"
    :data-testid="testid"
  >
    <template #note>
      <span
        v-if="note !== undefined && note.parts.length > 0"
        class="c-agent-switch__note"
        :class="{ 'c-agent-switch__note_strong': note.kind === 'failure' }"
        :role="note.kind === 'failure' ? 'alert' : undefined"
        data-testid="agent-state"
      >
        <span
          v-if="note.dot"
          class="c-agent-switch__dot"
          aria-hidden="true"
          data-testid="agent-state-dot"
        ></span>
        <c-facts :parts="note.parts" :wrap="phone" />
      </span>
    </template>
    <span class="c-agent-switch__controls">
      <c-icon-button
        v-if="!readonly && note?.kind === 'failure'"
        icon="restart"
        :label="w().common.retry"
        :disabled="retrying"
        data-testid="agent-retry"
        @click="$emit('retry')"
      />
      <c-switch
        :label="title ?? t().mcp.title"
        :model-value="on"
        :data-testid="`${testid}-control`"
        @update:model-value="(value) => $emit('pick', value)"
      />
    </span>
  </c-setting-row>
</template>

<style lang="sass" scoped>
// «Спробувати знову» stands before the switch, centred with it (as «Змінити пароль» in «Мережа»)
.c-agent-switch__controls
  display: flex
  align-items: center
  gap: space(2)

// the row's note slot already pushes right and sets the tone; this only lays the dot beside the words
.c-agent-switch__note
  display: inline-flex
  align-items: center
  gap: space(2)
  min-width: 0
  overflow: hidden
  white-space: nowrap
  +phone
    overflow: visible
    white-space: normal

// the queue pill's dot, lit: the server is working
.c-agent-switch__dot
  flex: none
  width: size(dot)
  height: size(dot)
  border-radius: radius(round)
  background: icon-ink(1)

// a failure reads a tone up
.c-agent-switch__note_strong
  +tone(2)
</style>
