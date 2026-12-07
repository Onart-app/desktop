/**
 * The header every `/rpc/*` and `/api/*` request, and every non-GET request, must carry;
 * its value names the client (`cli`, `spa`, `mcp`) for the logs.
 */
export const CLIENT_HEADER = 'x-onart-client';

/**
 * The header an agent's call carries to name its author: `agent:<project>` from the CLI's
 * `--author` or the MCP client's name. Optional; the log falls back to the {@link CLIENT_HEADER} value.
 */
export const AGENT_HEADER = 'x-onart-agent';

/**
 * The header that groups the procedure calls of one agent call into one row of the call log:
 * `<channel>:<what>:<uuid>` (`mcp:generate.submit:…`, `cli:run:…`), built and read by `callHeader` /
 * `parseCallHeader` of `agent.ts`. A `onart run --wait` that polls sends the same value each time, so it is one row.
 */
export const CALL_HEADER = 'x-onart-call';

/**
 * The header that carries the user's word for an act with no way back (`needsWord` of `access.ts`): `yes`. An agent gets the word
 * from its user and the CLI sends it on `--yes`; the server answers such a call without it `CONFIRM_NEEDED`. The user's own
 * clients need no word.
 */
export const CONFIRMED_HEADER = 'x-onart-confirmed';

/** The value of {@link CONFIRMED_HEADER} that counts as the word. */
export const CONFIRMED_VALUE = 'yes';

/**
 * The `CLIENT_HEADER` value of the SPA: the user's own hands. The web client sends it and the server reads it
 * to tell the user's calls from an agent's (who owns an LLM task in the queue). It is the one client whose LLM
 * tasks are the user's (`llmAuthorOf`): the shell and the launcher make none, though both are the user's clients too
 * (`USER_CLIENT_NAMES`).
 */
export const SPA_CLIENT_NAME = 'web';

/** The `CLIENT_HEADER` value of the Electron shell (the user's window, tray and memory menu). */
export const SHELL_CLIENT_NAME = 'shell';

/** The `CLIENT_HEADER` value of the launcher (`onart up` / `onart down` start and stop the studio through it). */
export const LAUNCHER_CLIENT_NAME = 'launcher';

/** Where the server mounts oRPC. */
export const RPC_PREFIX = '/rpc';

/** The studio server's default port; `config.json` `ports.server` overrides it. */
export const DEFAULT_SERVER_PORT = 9240;

/** The engine's default port; `config.json` `ports.engine` overrides it. */
export const DEFAULT_ENGINE_PORT = 9241;

/** The port of the user's own llama-server, outside the studio's {@link LLM_PORT_RANGE}: a world or an instance never binds or names it. */
export const LEAD_LLM_PORT = 9245;

/**
 * The Figma plugin scan owns these ports: the studio never binds them, and a
 * setting never names one. Both ends included.
 */
export const RESERVED_PORTS = { from: 9223, to: 9232 } as const;

/** True when `port` lies in {@link RESERVED_PORTS}. */
export const isReservedPort = (port: number): boolean =>
  port >= RESERVED_PORTS.from && port <= RESERVED_PORTS.to;

/** The ports the studio's own llama-server takes, first free one first. Both ends included. */
export const LLM_PORT_RANGE = { from: 9250, to: 9254 } as const;

/** True when `port` is one the studio's llama-server may take ({@link LLM_PORT_RANGE}). */
export const isLlmPort = (port: number): boolean =>
  port >= LLM_PORT_RANGE.from && port <= LLM_PORT_RANGE.to;

/** Why the studio, an agent's studio or a world may not bind a port of {@link LLM_PORT_RANGE}. */
export const LLM_PORT_MESSAGE = `ports ${String(LLM_PORT_RANGE.from)}–${String(LLM_PORT_RANGE.to)} are the studio's llama-server's; pick another`;

/** The port of the MCP server the studio supervises; `agent.mcp.port` overrides it. */
export const DEFAULT_MCP_PORT = 9243;

/** The Vite dev server's port: never the MCP server's. */
export const DEV_SERVER_PORT = 9242;

/** The ports the agents' own app instances take (the shell's slots); never the MCP server's. Both ends included. */
export const AGENT_INSTANCE_PORTS = { from: 9260, to: 9289 } as const;

/** True when `port` lies in {@link AGENT_INSTANCE_PORTS}. */
export const isAgentInstancePort = (port: number): boolean =>
  port >= AGENT_INSTANCE_PORTS.from && port <= AGENT_INSTANCE_PORTS.to;

/** Why `agent.mcp.port` may not name the dev server's port or one of the agents' instances. */
export const MCP_PORT_MESSAGE = `port ${String(DEV_SERVER_PORT)} is the dev server's and ${String(AGENT_INSTANCE_PORTS.from)}–${String(AGENT_INSTANCE_PORTS.to)} are the agents' app instances'; pick another`;

/** Where `onart mcp --http` serves the MCP endpoint: the URL the «Агент» section shows is `http://127.0.0.1:<port>` + this. */
export const MCP_HTTP_PATH = '/mcp';

/**
 * The exit code of `onart mcp --http` when its port is already taken (`EADDRINUSE`): the studio's supervisor reads it as
 * `port-busy` (a state, not a crash) without parsing the log.
 */
export const MCP_PORT_BUSY_EXIT = 12;

/**
 * How long the studio keeps the files of a deleted model, LLM or LoRA in its holding folder (`undoDelete` brings them back until it
 * ends): the one owner of the window the core holds them for and the SPA's history row counts its `expires` from.
 */
export const UNDO_WINDOW_MS = 60_000;

/**
 * What a refusal says when the queue's work stands in the way. An agent reads it too, and the queue it sees may be shorter than the
 * studio's, so it names no job and no helper call.
 */
export const STUDIO_AT_WORK = 'the studio is at work: let it finish, then try again';

/**
 * The header a window of the user's sends with every call to say which side it shows: `session` while it shows the
 * anonymous session, `normal` (or none) for every other workspace. The server answers that side's work in full and the other
 * side's as one opaque row. Read only from the user's clients: an agent is always `normal`, whatever it sends.
 */
export const SIDE_HEADER = 'x-onart-side';

/** The two sealed sides of the studio: the anonymous session, and every normal workspace. */
export const SIDES = ['normal', 'session'] as const;

/** One of the two sides. */
export type Side = (typeof SIDES)[number];

/** The other side. */
export const otherSide = (side: Side): Side => (side === 'session' ? 'normal' : 'session');
