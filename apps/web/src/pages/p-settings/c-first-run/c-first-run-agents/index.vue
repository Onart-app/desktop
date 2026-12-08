<script setup lang="ts">
import { computed, ref } from 'vue';

import { useAgentStatus } from '../../../../entities/agent/index.ts';
import { w } from '../../../../shared/i18n/index.ts';
import { CSegmented, CSourceChoice, CSwitchRow } from '../../../../shared/ui/index.ts';
import {
  AGENT_CLIENTS,
  CAgentSnippet,
  CONNECT_WAYS,
  connectOf,
  useAgent,
  useAgentClient,
} from '../../../../widgets/c-settings-agent/index.ts';
import CFirstRunChoice from '../c-first-run-choice/index.vue';

import type { AgentMark } from '../../../../shared/ui/index.ts';
import type { ConnectWay } from '../../../../widgets/c-settings-agent/index.ts';

/**
 * `<c-first-run-agents />` — the third screen's body, the way an agent connects, one under another on the window's one left line: the agent's cell («Агент» over its
 * name, the agent's logo button opening the section's own list), the three ways in one segmented well, the MCP server's switch (not for «CLI Onart», which needs no
 * server), the way's note when it does not fit the agent, and the blocks to paste, each with its own copy. The agent is the section's own choice (`useAgentClient`) and the switch is its
 * one `settings.set`; the way is view state. Test ids: `agent-step`, `agent-step-agent`, `agent-step-mcp`.
 */
const t = () => w().web.widgets.cSettingsAgent;
const agent = useAgent();
const status = useAgentStatus();
const client = useAgentClient();
const way = ref<ConnectWay>('url');

const choices = computed(() => {
  const [first, ...rest] = AGENT_CLIENTS.map((one) => ({
    value: one.id,
    label: one.name,
    // the agent table and the logo set share the tools' ids
    mark: one.id as AgentMark,
  }));
  return first === undefined ? rest : [first, 'sep' as const, ...rest];
});
const name = computed(() => AGENT_CLIENTS.find((one) => one.id === client.value)?.name ?? '');
const view = computed(() =>
  connectOf(way.value, status.data.value?.url ?? '', status.data.value?.paths, client.value),
);
const snippets = computed(() => [...view.value.blocks, ...(view.value.tail ?? [])]);
</script>

<template>
  <div class="c-first-run-agents" data-testid="agent-step">
    <c-first-run-choice
      line
      :label="w().web.pages.pSettings.firstRun.agent"
      :name="name"
      data-testid="agent-step-agent"
    >
      <c-source-choice
        :choices="choices"
        :chosen="client"
        :label="t().agentOf(name)"
        data-testid="agent-picker"
        @pick="(value) => (client = value)"
      />
    </c-first-run-choice>
    <div class="c-first-run-agents__way">
      <c-segmented v-model="way" :label="t().waysLabel" :options="CONNECT_WAYS" fill wrap />
    </div>
    <c-switch-row
      v-if="way !== 'cli'"
      :model-value="agent.on.value"
      class="c-first-run-agents__switch"
      :title="t().mcp.title"
      :description="t().mcp.description"
      test-id="agent-step-mcp"
      @update:model-value="(on) => void agent.pickSwitch(on)"
    />
    <p v-if="view.note" class="c-first-run-agents__note" role="status">{{ view.note }}</p>
    <!-- a block's words wrap as boxes inside its code: the measure reads them as edges (it should read the code's content box) -->
    <div
      class="c-first-run-agents__snippets"
      data-edge-free="a code block's wrapped words: its indentation is content"
    >
      <c-agent-snippet
        v-for="snippet in snippets"
        :key="snippet.id"
        :snippet="snippet"
        :off="!agent.on.value && way === 'url'"
      />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the cells stand on the window's one left line: no page inset of their own
.c-first-run-agents
  display: flex
  flex-direction: column
  --page-inset-x: 0
  +hairline(top)

// the ways' well on a row of its own, 12 above and below, a hairline under it
.c-first-run-agents__way
  padding: space(3) 0
  +hairline(bottom)
  // the three ways' words are wider than a phone's well: the items take a thinner inset
  +phone
    --well-item-pad: #{space(2)}

.c-first-run-agents__switch
  +hairline(bottom)

.c-first-run-agents__note
  margin: space(3) 0 0
  +text(label, 1)

.c-first-run-agents__snippets
  display: flex
  flex-direction: column
  --page-inset-x: 0
</style>
