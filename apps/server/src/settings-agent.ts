import { AppError, isRecord } from '@onart/contracts';

import type { StudioConfig } from './config.ts';
import type {
  AgentSettingsPatchSchema,
  AgentPortRefusalDetails,
  MaintenanceStatus,
} from '@onart/contracts';
import type { z } from 'zod';

/** A validated change of the «Агент» section (the port already judged by the contract). */
export type AgentPatch = z.output<typeof AgentSettingsPatchSchema>;

/**
 * What the settings tell the MCP runtime: the switch or the port changed. The runtime is built after the settings (it
 * needs the layout and the bus), so `wire` binds this once it exists. The runtime reads the new values from the live config.
 */
export interface McpHooks {
  changed: () => void;
  /** The studio moved to another port: the child reads the studio's address only at its start, so it starts afresh. */
  studioMoved: () => void;
}

/** A late-bound {@link McpHooks}: empty until `wire` has built the runtime (and in a settings store used alone). */
export interface McpHooksRef {
  current?: McpHooks | undefined;
}

/** A stored sub-section with the keys a patch names on top; keys it leaves out or gives as `undefined` stay as they are. */
const merged = (stored: unknown, patch: object | undefined): Record<string, unknown> => ({
  ...(isRecord(stored) ? stored : {}),
  ...Object.fromEntries(Object.entries(patch ?? {}).filter(([, value]) => value !== undefined)),
});

/**
 * The `agent` section of `config.json` after a change: `mcp` and `maintenance` merged key by key into what is stored, so a call
 * for the switch keeps the port and a call for the message keeps the switch. Only keys the patch names are written.
 */
export const agentFile = (stored: unknown, patch: AgentPatch): Record<string, unknown> => {
  const kept = isRecord(stored) ? stored : {};
  return {
    ...kept,
    ...(patch.mcp === undefined ? {} : { mcp: merged(kept.mcp, patch.mcp) }),
    ...(patch.maintenance === undefined
      ? {}
      : { maintenance: merged(kept.maintenance, patch.maintenance) }),
  };
};

/** The ports the MCP server may not share: the studio's own (configured and in force) and the engine's configured one. */
const takenPorts = (
  config: Pick<StudioConfig, 'ports'>,
  listeningPort: number,
): readonly (readonly [AgentPortRefusalDetails['reason'], number])[] => [
  ['studio-port', config.ports.server],
  ['studio-port', listeningPort],
  ['engine-port', config.ports.engine],
];

/**
 * The refusal of a port the MCP server may not take, or `undefined`. The contract already refuses the Figma and llama-server
 * ranges, the dev server's port and the agents' instances; only the studio and the engine are known here. Judged on the config the
 * change would leave, and only when the change names `agent.mcp.port` (a refusal of `network.port` clashing with a stored MCP
 * port is the same `INVALID_INPUT`, with `key` `network.port`).
 *
 * @returns the `INVALID_INPUT` with `details { key, reason }` (`AgentPortRefusalDetails`)
 */
export const mcpPortRefusal = (
  after: Pick<StudioConfig, 'ports' | 'agent'>,
  patch: {
    readonly agent?: AgentPatch | undefined;
    readonly network?: { port?: number | undefined } | undefined;
  },
  listeningPort: number,
): AppError | undefined => {
  const named = {
    mcpPort: patch.agent?.mcp?.port !== undefined,
    studioPort: patch.network?.port !== undefined,
  };
  if (!named.mcpPort && !named.studioPort) {
    return undefined;
  }
  const port = after.agent.mcp.port;
  const clash = takenPorts(after, listeningPort).find(([, taken]) => taken === port);
  if (clash === undefined) {
    return undefined;
  }
  const key = named.mcpPort ? 'agent.mcp.port' : 'network.port';
  const details: AgentPortRefusalDetails = { key, reason: clash[0] };
  const who = clash[0] === 'studio-port' ? "the studio's" : "the engine's";
  return new AppError(
    'INVALID_INPUT',
    `Port ${String(port)} is ${who} own; pick another for the MCP server`,
    {
      details,
    },
  );
};

/**
 * The user's «Обслуговування» as agents meet it: `{ message }` while the switch is on, else `null`. Read from the live
 * config at each call, so a change acts on the next submit.
 */
export const maintenanceOf = (config: Pick<StudioConfig, 'agent'>): MaintenanceStatus | null =>
  config.agent.maintenance.enabled ? { message: config.agent.maintenance.message } : null;
