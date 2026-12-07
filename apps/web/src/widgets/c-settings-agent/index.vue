<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import { useSettingsReadOnly } from '../../entities/settings/index.ts';
import { isLoopbackHost, portFieldListeners } from '../../shared/lib/index.ts';
import { CField, CPage, CPageRow, CSettingsGate } from '../../shared/ui/index.ts';
import { PORT_PLACEHOLDER } from './agent-view.ts';
import CAgentCell from './c-agent-cell/index.vue';
import CAgentConnect from './c-agent-connect/index.vue';
import CAgentMaintenance from './c-agent-maintenance/index.vue';
import CAgentLog from './c-agent-log/index.vue';
import CAgentSkeleton from './c-agent-skeleton/index.vue';
import CAgentSwitch from './c-agent-switch/index.vue';
import { useAgent } from './use-agent.ts';
import { useAgentRetry } from './use-agent-retry.ts';
import { useMaintenance } from './use-maintenance.ts';
import { useLog } from './use-log.ts';

/**
 * The «Агент» section of the settings: everything about an
 * agent of another project working with Onart, a `c-page` of rows and groups (the page owns the insets and every hairline; the maintenance row and the two groups are page items) — the first row of two cells: the switch of the MCP server (a `c-setting-row` with a short description and a
 * `c-switch`, one `settings.set`; the state on the description's line) | «Порт» (edited like «Мережа»'s, the refusals in
 * words), «Обслуговування» (the user's switch that stops agents' generations | his message to them, a row of two cells like the first, from `settings.get`), «Підключити агента» (the three ways, each over blocks to copy: the address, the commands and the config of that way, the skill under «CLI»; another device has no address to show) and «Журнал» (what the
 * agents called, 50 rows at a time, newer ones arriving live; it grows inside the page's one scroll). Until the first answer the body is `c-agent-skeleton`, never a bare «…»; while the MCP switch is off the address way's blocks are dim. The state and the log come from the query cache (`agent.status`,
 * `agent.calls`; the `agent.mcp` and `agent.call` events write into it). The form follows the HOST (`settings.set` is PC-only):
 * another device sees the facts and the log (not the address, which would point at itself). The page places it and draws the title.
 */
const t = () => w().web.widgets.cSettingsAgent;
const agent = useAgent();
const { status } = agent;
const retry = useAgentRetry();
const maintenance = useMaintenance();
const log = useLog();
// the switch and the maintenance are settings (another device edits them while its right «Налаштування» is on); the port and the connect paths are this PC's
const readOnly = useSettingsReadOnly();
const onPc = isLoopbackHost(window.location.hostname);
const { onKeydown, onFocusOut } = portFieldListeners(() => agent.commitPort());
</script>

<template>
  <c-settings-gate :pending="false" :failed="status.isError.value">
    <c-agent-skeleton v-if="status.isPending.value" />
    <c-page v-else-if="status.data.value" data-testid="settings-agent">
      <c-page-row :cells="2" data-testid="agent-first-row">
        <c-agent-switch
          :on="agent.on.value"
          :note="agent.note.value"
          :readonly="readOnly"
          :retrying="retry.retrying.value"
          @pick="(on) => void agent.pickSwitch(on)"
          @retry="() => void retry.retry()"
        />
        <c-field
          v-if="onPc"
          v-model="agent.portText.value"
          cell
          numeric
          :clear-row="false"
          :label="t().port"
          :placeholder="PORT_PLACEHOLDER"
          data-testid="agent-port"
          @focusout="onFocusOut"
          @keydown="onKeydown"
          @keydown.esc="agent.onPortEscape"
        >
          <template #facts>
            <span
              v-if="agent.refusal.value !== null"
              class="c-settings-agent__refusal"
              role="alert"
              data-testid="agent-port-refusal"
              >{{ agent.refusal.value }}</span
            >
          </template>
        </c-field>
        <c-agent-cell
          v-else
          :caption="t().port"
          :value="status.data.value.port"
          data-testid="agent-port"
        />
      </c-page-row>
      <c-agent-maintenance
        v-model:message="maintenance.text.value"
        :on="maintenance.on.value"
        :readonly="readOnly"
        @pick="(on) => void maintenance.pickSwitch(on)"
        @commit="() => void maintenance.commitMessage()"
      />
      <c-agent-connect
        v-if="onPc"
        :url="status.data.value.url"
        :paths="status.data.value.paths"
        :off="!agent.on.value"
      />
      <c-agent-log
        :calls="log.calls.value"
        :more="log.more.value"
        :loading="log.loading.value"
        @more="log.loadMore"
      />
    </c-page>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
.c-settings-agent__refusal
  +cell-facts(true)
</style>
