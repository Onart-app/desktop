import { w } from '../../shared/i18n/index.ts';
import { DEFAULT_MCP_PORT } from '@onart/contracts';
import { useMutation } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useAgentStatus } from '../../entities/agent/index.ts';
import { useSettingActs, useStudioApi } from '../../shared/api/index.ts';
import { usePortField } from '../../shared/lib/index.ts';
import { checkPort, portDraft, refusalWords, stateNote } from './agent-view.ts';
import { useSettingSwitch } from '../../entities/settings/index.ts';

import type { AgentNote } from './agent-view.ts';

const t = () => w().web.widgets.cSettingsAgent;

/**
 * The state and actions of the «Агент» section's head groups: the switch, the state beside it and the «Порт» field. The
 * state comes from `agent.status` (the query cache; `agent.mcp` events write into it), never from a copy; a commit is ONE
 * `settings.set` with only the key that changed. The port is judged by the contracts' rule before anything is sent (a refusal
 * keeps the typed text); the studio's own refusals (its ports) are worded from the typed `details.reason`.
 */
export function useAgent() {
  const { orpc } = useStudioApi();
  const status = useAgentStatus();
  const save = useMutation(orpc.settings.set.mutationOptions());
  const acts = useSettingActs();

  const enabled = computed(() => status.data.value?.enabled ?? false);
  const storedPort = computed(() => status.data.value?.port ?? DEFAULT_MCP_PORT);

  const { on, pickSwitch } = useSettingSwitch(enabled, (next) =>
    acts.act({ agent: { mcp: { enabled: next } } }, next ? t().mcp.on : t().mcp.off),
  );

  const {
    text: portText,
    refusal,
    commit: commitPort,
    onEscape: onPortEscape,
  } = usePortField(storedPort, {
    check: checkPort,
    draft: portDraft,
    send: async (port) => {
      const answer = await save.mutateAsync({ agent: { mcp: { port } } });
      return answer.agent?.mcp.port ?? port;
    },
    refusalOf: refusalWords,
  });

  const note = computed<AgentNote>(() =>
    status.data.value === undefined ? { kind: 'facts', parts: [] } : stateNote(status.data.value),
  );

  return { status, on, pickSwitch, portText, refusal, commitPort, onPortEscape, note };
}
