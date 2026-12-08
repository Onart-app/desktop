import { authorOfName } from '@onart/contracts';
import { McpServer, CLIENT_INFO_META_KEY } from '@modelcontextprotocol/server';

import cliPackage from '../../package.json' with { type: 'json' };
import { callIdentity } from '../call-identity.ts';
import { CliAbort } from '../failure.ts';
import { INSTRUCTIONS } from './instructions.ts';
import { withPreviews, withSheet } from './preview.ts';
import { createProgress } from './progress.ts';
import { toToolResult } from './result.ts';
import { mcpOffFailure, watchSwitch } from './switch.ts';
import { feedTool } from './tools/feed.ts';
import { apiChangeTool, apiReadTool } from './tools/api.ts';
import { framesTool } from './tools/frames.ts';
import { generateTool } from './tools/generate.ts';
import { jobsTool } from './tools/jobs.ts';
import { modelsTool } from './tools/models.ts';
import { onartTool } from './tools/onart.ts';
import { postprocessTool } from './tools/postprocess.ts';
import { profilesTool } from './tools/profiles.ts';
import { projectsTool } from './tools/projects.ts';
import { studioTool } from './tools/studio.ts';
import { workspacesTool } from './tools/workspaces.ts';

import type { CliEnvironment } from '../environment.ts';
import type { CliFailure } from '../failure.ts';
import type { Progress } from './progress.ts';
import type { McpSwitch, SwitchWatch } from './switch.ts';
import type { ToolContext, ToolDefinition } from './tool-context.ts';
import type { AgentAuthor } from '@onart/contracts';
import type { CallToolResult, ServerContext } from '@modelcontextprotocol/server';

/** The server's name as clients show it (`mcp__onart__<tool>` in Claude Code). */
export const SERVER_NAME = 'onart';
/**
 * The server's version, in `serverInfo`: the app's own, which every package of the repo carries and the build stamps on the
 * studio; the bundler inlines this file, so an installed `cli.mjs` reports it with no package.json beside it.
 */
const SERVER_VERSION: string = cliPackage.version;

/**
 * Every tool the server offers, in the order `tools/list` shows them. A new tool is one line here
 * (skill `add-mcp-tool`).
 */
export const TOOLS: readonly ToolDefinition[] = [
  studioTool,
  projectsTool,
  workspacesTool,
  modelsTool,
  profilesTool,
  generateTool,
  jobsTool,
  framesTool,
  postprocessTool,
  feedTool,
  apiReadTool,
  apiChangeTool,
];

/** The one tool `onart mcp` serves unless `--tools` asks for the twelve. */
export const ONART_TOOLS: readonly ToolDefinition[] = [onartTool];

/** What `buildServer` needs from `onart mcp`'s command line and environment. */
export interface ServerSettings {
  readonly io: CliEnvironment;
  /** `onart mcp --tools`: serve the twelve tools of {@link TOOLS} (and their instructions) instead of the one. */
  readonly allTools?: boolean;
  /** The bound of one studio call (`--timeout`). */
  readonly timeoutMs: number;
  /** The author a call that names none signs with. */
  readonly author: AgentAuthor;
  /**
   * The switch in Settings → Agent: over stdio each call asks it before it runs and while it waits, and a call that
   * finds it off ends with `FORBIDDEN`. Absent over HTTP, where the studio ends the process itself.
   */
  readonly gate?: McpSwitch;
  /** Milliseconds between two looks at the switch while a call runs; default 5000. */
  readonly switchPollMs?: number;
  /** Called when a call found the switch off: `onart mcp` ends the session (never the jobs it started). */
  readonly onSwitchOff?: () => void;
}

/** What the connecting client says about itself, known before any call. */
export interface Connection {
  /** The agent's name from the `x-onart-agent` header of its config (HTTP); absent over stdio. */
  readonly agent?: string | undefined;
}

/** The pause between two looks at the switch while a call runs. */
const SWITCH_POLL_MS = 5000;

/** A progress sink for this call, or none when the client sent no token. */
function progressFor(context: ServerContext): Progress | undefined {
  const token = context.mcpReq._meta?.progressToken;
  if (token === undefined) {
    return undefined;
  }
  return createProgress({
    send: ({ progress, message }) =>
      context.mcpReq.notify({
        method: 'notifications/progress',
        params: { progressToken: token, progress, message },
      }),
  });
}

/** The client's own name from the per-request envelope (protocol 2026-07-28), when it sent one. */
function clientNameOf(context: ServerContext): string | undefined {
  const info = (context.mcpReq.envelope as Record<string, unknown> | undefined)?.[
    CLIENT_INFO_META_KEY
  ];
  const name = (info as { name?: unknown } | null | undefined)?.name;
  return typeof name === 'string' ? name : undefined;
}

/** The call log's action of a tool call: the tool's own naming (`api.<procedure>`), else the tool and its `action` field when the call named one (`jobs.wait`). */
function toolAction(definition: ToolDefinition, args: unknown): string {
  const action = (args as { action?: unknown } | null)?.action;
  if (definition.callAction !== undefined) {
    return definition.callAction(args as never);
  }
  return typeof action === 'string' ? `${definition.name}.${action}` : definition.name;
}

/** What a handler that threw (a bug, not a studio failure) becomes: `INTERNAL`, never a protocol error. */
const internalFailure = (error: unknown): CliFailure => ({
  exitCode: 2,
  error: {
    code: 'INTERNAL',
    message: `onart mcp failed: ${error instanceof Error ? error.message : String(error)}`,
  },
});

/** One tool call as the SDK hands it over. */
interface Call {
  readonly definition: ToolDefinition;
  readonly args: unknown;
  readonly context: ServerContext;
}

/** The server a call runs in: its settings and what the connecting client said about itself. */
interface Wiring {
  readonly settings: ServerSettings;
  readonly connection: Connection;
}

/** Who is calling (the config header, else the envelope's client name, else the default author) and which call this is. */
const identityOf = ({ definition, args, context }: Call, { settings, connection }: Wiring) =>
  callIdentity(
    'mcp',
    toolAction(definition, args),
    connection.agent ?? clientNameOf(context) ?? settings.author,
  );

/**
 * The author a call that names none signs with: the name in the HTTP config's `x-onart-agent` header, else the
 * default (over stdio, `--author` or the project folder's name: the client's own name never replaces it).
 */
const defaultAuthorOf = ({ settings, connection }: Wiring): AgentAuthor =>
  authorOfName(connection.agent) ?? settings.author;

/** True, after telling the server to end the session, when the switch is off before the call starts. */
async function offBeforeCall({ settings }: Wiring, signal: AbortSignal): Promise<boolean> {
  if (settings.gate === undefined || !(await settings.gate.isOff(signal))) {
    return false;
  }
  settings.onSwitchOff?.();
  return true;
}

/** What a handler that threw ends the call with: the switch's `FORBIDDEN` when it was the wait that ended, else its failure as a result. */
function failedCall(
  error: unknown,
  call: Call,
  tool: ToolContext,
  switchedOff: boolean,
): CallToolResult {
  const { name } = call.definition;
  if (switchedOff) {
    // Switched off while waiting: the wait ended, the jobs run on.
    return toToolResult(mcpOffFailure(true), name);
  }
  tool.io.stderr(
    `onart mcp: ${name} threw: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  return toToolResult(error instanceof CliAbort ? error.failure : internalFailure(error), name);
}

/** The pictures a result carries to look at: the frames of `preview: true`, the contact sheet of `frames {action: sheet}`. */
function withPictures(
  call: Call,
  result: CallToolResult,
  tool: ToolContext,
  image: Uint8Array | undefined,
): Promise<CallToolResult> {
  const input = call.args as { preview?: unknown; action?: unknown } | null;
  if (input?.preview === true) {
    return withPreviews(result, tool);
  }
  const sheet =
    (call.definition.name === 'frames' && input?.action === 'sheet') ||
    (call.definition.name === 'onart' &&
      /^\s*(?:onart\s+)?sheet\b/i.test(String((call.args as { command?: unknown }).command)));
  return sheet ? withSheet(result, image) : Promise.resolve(result);
}

/** The handler under the call's signal, its outcome as a result; a failure becomes a result, never a protocol error. */
async function runTool(
  call: Call,
  tool: ToolContext,
  watch: SwitchWatch | undefined,
): Promise<CallToolResult> {
  const { definition, args, context } = call;
  try {
    const outcome = await definition.run(args, tool);
    return await withPictures(
      call,
      toToolResult(outcome, definition.name),
      tool,
      'image' in outcome ? outcome.image : undefined,
    );
  } catch (error) {
    if (context.mcpReq.signal.aborted) {
      // Cancelled by the client: the SDK drops whatever is returned.
      throw error;
    }
    return failedCall(error, call, tool, watch?.signal.aborted === true);
  }
}

/**
 * One tool call: under the switch when there is one (looked at before the call and every few seconds while it runs), with the
 * call's identity on every studio request.
 */
async function callTool(call: Call, wiring: Wiring): Promise<CallToolResult> {
  const { settings } = wiring;
  const { context } = call;
  const progress = progressFor(context);
  const watch =
    settings.gate && watchSwitch(settings.gate, settings.switchPollMs ?? SWITCH_POLL_MS);
  const tool: ToolContext = {
    ...settings,
    author: defaultAuthorOf(wiring),
    signal: watch ? AbortSignal.any([context.mcpReq.signal, watch.signal]) : context.mcpReq.signal,
    progress,
    identity: identityOf(call, wiring),
  };
  try {
    return (await offBeforeCall(wiring, context.mcpReq.signal))
      ? toToolResult(mcpOffFailure(false), call.definition.name)
      : await runTool(call, tool, watch);
  } finally {
    progress?.stop();
    watch?.stop();
    if (watch?.signal.aborted === true) {
      settings.onSwitchOff?.();
    }
  }
}

/** The MCP server with every tool of `TOOLS` registered. */
export function buildServer(
  settings: ServerSettings,
  tools: readonly ToolDefinition[] = settings.allTools === true ? TOOLS : ONART_TOOLS,
  connection: Connection = {},
): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    tools === ONART_TOOLS ? {} : { instructions: INSTRUCTIONS },
  );
  for (const definition of tools) {
    server.registerTool(
      definition.name,
      {
        title: definition.title,
        description: definition.description,
        inputSchema: definition.input,
        annotations: definition.annotations,
      },
      (args, context) => callTool({ definition, args, context }, { settings, connection }),
    );
  }
  return server;
}
