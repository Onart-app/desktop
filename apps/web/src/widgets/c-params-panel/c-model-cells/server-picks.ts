import { w } from '../../../shared/i18n/index.ts';

import type { MenuItem } from '../../../shared/ui/index.ts';
import type { LlmServer } from '@onart/contracts';

/** The prefix of the «Асистент» menu's rows that put the assistant on another of the connected servers: `<prefix><server id>`. */
export const SERVER_PICK = '__use-server:';

/**
 * The «Асистент» menu's server rows under «Інший сервер» while it is on: one per connected server (its host), the one the assistant runs on
 * marked with the pin; a press puts the assistant on that server (`llm.active`) and keeps the menu open on its models. None with a single
 * server: there is nothing to choose.
 */
export function serverPicks(servers: readonly LlmServer[], active: string | undefined): MenuItem[] {
  if (servers.length < 2) {
    return [];
  }
  return servers.map((server) => ({
    value: `${SERVER_PICK}${server.id}`,
    label: server.host,
    icon: server.id === active ? ('pin' as const) : ('server' as const),
    action: true,
    keep: true,
    ...(server.id === active ? { hint: w().web.widgets.cSettingsCloud.inAssistant } : {}),
  }));
}
