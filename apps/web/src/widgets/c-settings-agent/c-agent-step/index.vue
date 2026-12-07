<script setup lang="ts">
import { computed } from 'vue';

import { useAgentStatus } from '../../../entities/agent/index.ts';
import { isLoopbackHost } from '../../../shared/lib/index.ts';
import { CDivider, CNoteLine } from '../../../shared/ui/index.ts';
import { CONNECT_WAYS, cliView, commandFailed, commandFailedFact } from '../agent-view.ts';
import CAgentPicker from '../c-agent-picker/index.vue';
import CAgentSkill from '../c-agent-skill/index.vue';
import CAgentSnippet from '../c-agent-snippet/index.vue';
import CAgentSwitch from '../c-agent-switch/index.vue';
import { useAgent } from '../use-agent.ts';
import { useAgentClient } from '../use-agent-client.ts';
import { useAgentRetry } from '../use-agent-retry.ts';

/**
 * `<c-agent-step />` — the first-run window's agents screen body, the two things of the «Агент» section an agent needs first: the
 * MCP server's switch row (`c-agent-switch`, one `settings.set`) and, under the way's name «CLI Onart» (the «Підключити агента» group's
 * third way) with the agent's picker (`c-agent-picker`, the section's own choice), the `onart status` command and where that agent reads
 * its instructions (`c-agent-snippet`) and the skill to save (`c-agent-skill`).
 * A device that is not this PC reads the switch as a fact and gets no commands and no skill. The parent places it and draws the
 * heading and the way on.
 */
const agent = useAgent();
const retry = useAgentRetry();
const status = useAgentStatus();
const phoneForm = !isLoopbackHost(window.location.hostname);
/** The third way's name, the same as in the section. */
const cliWay = (): string => CONNECT_WAYS[2].label;
const client = useAgentClient();
const cli = computed(() => cliView(status.data.value?.paths, client.value));
</script>

<template>
  <div class="c-agent-step" data-testid="agent-step">
    <c-agent-switch
      :on="agent.on.value"
      :note="agent.note.value"
      :readonly="phoneForm"
      :retrying="retry.retrying.value"
      @pick="(on) => void agent.pickSwitch(on)"
      @retry="() => void retry.retry()"
    />
    <template v-if="!phoneForm">
      <c-divider />
      <div class="c-agent-step__head">
        <p class="c-agent-step__way" data-testid="agent-step-cli">{{ cliWay() }}</p>
        <c-agent-picker />
      </div>
      <c-note-line
        v-if="commandFailed(status.data.value?.paths)"
        class="c-agent-step__fact"
        role="status"
        >{{ commandFailedFact() }}</c-note-line
      >
      <c-note-line v-if="cli.note" class="c-agent-step__fact" role="status">{{
        cli.note
      }}</c-note-line>
      <c-agent-snippet v-for="snippet in cli.blocks" :key="snippet.id" :snippet="snippet" />
      <c-agent-skill />
      <c-agent-snippet v-for="snippet in cli.tail" :key="snippet.id" :snippet="snippet" />
    </template>
  </div>
</template>

<style lang="sass" scoped>
.c-agent-step
  display: flex
  flex-direction: column

// the way's name at the left of its blocks' agent
.c-agent-step__head
  display: flex
  flex-wrap: wrap
  align-items: center
  justify-content: space-between
  gap: space(2)
  padding: space(3) space(4) 0

.c-agent-step__way
  margin: 0
  +text(value)

.c-agent-step__fact
  margin: 0
  padding: space(1) space(4) 0
</style>
