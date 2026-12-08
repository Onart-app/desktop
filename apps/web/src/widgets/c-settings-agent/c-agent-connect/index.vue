<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { CNoteLine, CSegmented } from '../../../shared/ui/index.ts';
import {
  commandFailedFact,
  CONNECT_HEAD,
  CONNECT_WAYS,
  commandFailed,
  connectOf,
} from '../agent-view.ts';
import CAgentHead from '../c-agent-head/index.vue';
import CAgentPicker from '../c-agent-picker/index.vue';
import CAgentSkill from '../c-agent-skill/index.vue';
import CAgentSnippet from '../c-agent-snippet/index.vue';
import { useAgentClient } from '../use-agent-client.ts';

import type { AgentPaths } from '@onart/contracts';
import type { ConnectWay } from '../agent-view.ts';

/**
 * `<c-agent-connect :url="status.url" :paths="status.paths" />` — the «Підключити агента» group of the «Агент»
 * section: its head (`c-agent-head`) with the picker of the agent (`c-agent-picker`) and a `c-segmented` of the three
 * ways to connect («MCP за адресою», «MCP-командою», «CLI Onart») over the mono blocks of the chosen way for the chosen agent
 * (`c-agent-snippet`, each with its own `copy`); a way that does not fit the agent says so and names the one that does. The two ways that run
 * the `onart` command say so when the program could not put it on the PATH (the blocks then hold the full path); «CLI Onart» goes
 * the command, the skill that teaches it (`c-agent-skill`), the folders where this agent takes a skill and the file(s) it reads as
 * instructions (`cliView`), with one line when the agent runs commands in only a part of its app. While the MCP server is off (`off`) the address way's blocks are dim. The way in view is view state, never a setting. It is a group of the `c-page` it stands in (a page item: the page draws the hairline above it and its parts take the page's insets).
 */
const t = () => w().web.widgets.cSettingsAgent;
defineOptions({ pageItem: true });
const props = defineProps<{
  /** The MCP address (`agent.status`'s `url`). */
  url: string;
  /** Where this studio's CLI is (`agent.status`'s `paths`); absent for a build that carries none. */
  paths?: AgentPaths | undefined;
  /** The MCP server is switched off: the blocks that point at its address are drawn dim (the command ways do not need it). */
  off?: boolean;
}>();

const way = ref<ConnectWay>('url');
const agent = useAgentClient();
const view = computed(() => connectOf(way.value, props.url, props.paths, agent.value));
</script>

<template>
  <div class="c-agent-connect" data-testid="agent-connect">
    <c-agent-head :title="CONNECT_HEAD.title" :description="CONNECT_HEAD.description">
      <div class="c-agent-connect__controls">
        <c-agent-picker class="c-agent-connect__picker" />
        <c-segmented
          v-model="way"
          class="c-agent-connect__ways"
          :label="t().waysLabel"
          :options="CONNECT_WAYS"
          wrap
        />
      </div>
    </c-agent-head>
    <c-note-line
      v-if="way !== 'url' && commandFailed(props.paths)"
      class="c-agent-connect__fact"
      role="status"
      data-testid="agent-connect-failed"
      >{{ commandFailedFact() }}</c-note-line
    >
    <c-note-line
      v-if="view.note"
      class="c-agent-connect__fact"
      role="status"
      data-testid="agent-connect-misfit"
      >{{ view.note }}</c-note-line
    >
    <c-agent-snippet
      v-for="snippet in view.blocks"
      :key="snippet.id"
      :snippet="snippet"
      :off="off === true && way === 'url'"
    />
    <template v-if="way === 'cli'">
      <c-agent-skill />
      <c-agent-snippet v-for="snippet in view.tail" :key="snippet.id" :snippet="snippet" />
    </template>
  </div>
</template>

<style lang="sass" scoped>
.c-agent-connect
  display: flex
  flex-direction: column

// the agent, then the way, on one row at every width; the picker stands as tall as the well, which grows when an item takes two lines
.c-agent-connect__controls
  display: flex
  flex-wrap: nowrap
  justify-content: flex-end
  +row(control-md)
  gap: space(2)
  min-width: 0
  max-width: 100%
  // a finger's height on the phone: the picker and the ways' well beside it take it from the row
  +phone
    +row(control-lg)

.c-agent-connect__controls :deep(.c-agent-connect__picker)
  align-self: stretch
  height: auto
  min-height: row-h(control-md)

// a window too narrow for the three ways on one line: the well takes the room the picker leaves and its items take two lines
.c-agent-connect__ways
  flex: 0 1 auto
  min-width: 0
  // the three ways' words in Ukrainian are wider than a phone's well: the items take a thinner inset
  +phone
    --well-item-pad: #{space(2)}

.c-agent-connect__fact
  margin: 0
  +page-padding
</style>
