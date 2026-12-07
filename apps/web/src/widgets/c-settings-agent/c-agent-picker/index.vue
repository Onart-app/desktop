<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { CSourceChoice } from '../../../shared/ui/index.ts';
import { AGENT_CLIENTS } from '../agent-clients.ts';
import { useAgentClient } from '../use-agent-client.ts';

import type { AgentMark } from '../../../shared/ui/index.ts';

/**
 * `<c-agent-picker />` — the agent to connect: the catalogs' source choice (`c-source-choice`) over the table's agents, the button the chosen tool's logo (tooltip «Агент: Claude Code»), the menu a logo and a name
 * per tool with the chosen one on a fill, «Інший агент» first (the default) and a separator under it, then the agents A to Z; no «Усі», as one tool is connected at a time. The choice is the window's (`useAgentClient`), so the section's ways and the first-run screen follow it. The parent places it.
 */
const t = () => w().web.widgets.cSettingsAgent;
const agent = useAgentClient();
const choices = computed(() => {
  const [first, ...rest] = AGENT_CLIENTS.map((client) => ({
    value: client.id,
    label: client.name,
    // the agent table and the logo set share the tools' ids
    mark: client.id as AgentMark,
  }));
  return first === undefined ? rest : [first, 'sep' as const, ...rest];
});
const label = computed(() =>
  t().agentOf(AGENT_CLIENTS.find((client) => client.id === agent.value)?.name ?? ''),
);
</script>

<template>
  <c-source-choice
    class="c-agent-picker"
    :choices="choices"
    :chosen="agent"
    :label="label"
    data-testid="agent-picker"
    @pick="(value) => (agent = value)"
  />
</template>

<style lang="sass" scoped>
// the button takes the height its row gives it (the ways' well beside it): 36 px, 40 on the phone
.c-agent-picker
  width: row-h(control-md)
  height: row-h(control-md)
  min-width: row-h(control-md)
</style>
