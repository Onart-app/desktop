import { w } from '../../shared/i18n/index.ts';
import { useMutation, useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';

const t = () => w().web.widgets.cSettingsAgent;

/**
 * «Спробувати знову» of the «Агент» section: after the MCP server failed, `agent.retry` forgets the sticky failure of
 * the port in force and starts the server afresh, and answers the status, which goes into the cache (the `agent.mcp` event says the
 * same). A refusal of the call is a toast; `retrying` is true while it runs.
 */
export function useAgentRetry() {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const call = useMutation(orpc.agent.retry.mutationOptions());

  async function retry(): Promise<void> {
    try {
      queryClient.setQueryData(
        orpc.agent.status.key({ type: 'query' }),
        await call.mutateAsync(undefined),
      );
    } catch {
      showToast({ text: t().mcp.startFailed, failed: true });
    }
  }

  return { retry, retrying: call.isPending };
}
