import { z } from 'zod';

import { MCP_HTTP_PATH } from './constants.ts';
import { ErrorCodeSchema } from './errors.ts';
import { TimestampSchema, TurnIdSchema } from './ids.ts';
import { AgentAuthorSchema } from './request.ts';

import type { AgentAuthor } from './request.ts';

// The «Агент» section's side of the API: the switch of the MCP
// server the backend supervises, the log of what agents called, and the skill text agents of other projects read.

/** The doors an agent comes in by: the MCP server (HTTP or stdio `onart mcp`) or the `onart` CLI (REST callers count as `cli`). */
export const AGENT_CHANNELS = ['mcp', 'cli'] as const;
/** The door an agent came in by. */
export const AgentChannelSchema = z.enum(AGENT_CHANNELS);
/** The door an agent came in by. */
export type AgentChannel = z.infer<typeof AgentChannelSchema>;

/**
 * Where the MCP server stands: `off` (the switch is off), `starting` (the process exists, its port does not answer yet),
 * `listening` (it answers), `failed` (it could not start or keeps crashing; the switch stays on and `reason` says why).
 */
export const AGENT_MCP_STATES = ['off', 'starting', 'listening', 'failed'] as const;
/** Where the MCP server stands. */
export const AgentMcpStateSchema = z.enum(AGENT_MCP_STATES);
/** Where the MCP server stands. */
export type AgentMcpState = z.infer<typeof AgentMcpStateSchema>;

/**
 * Why the MCP server is `failed`: `port-busy` (another program listens on the port), `no-cli` (this build carries no CLI to
 * run, or the studio has no launcher: an agent's or a test's studio), `not-ready` (it did not answer in time), `crashed`
 * (three exits in ten minutes), `other`.
 */
export const AGENT_MCP_FAILURES = ['port-busy', 'no-cli', 'not-ready', 'crashed', 'other'] as const;
/** Why the MCP server is `failed`. */
export const AgentMcpFailureSchema = z.enum(AGENT_MCP_FAILURES);
/** Why the MCP server is `failed`. */
export type AgentMcpFailure = z.infer<typeof AgentMcpFailureSchema>;

/**
 * The MCP URL an agent on this PC (not in WSL, which cannot reach a Windows loopback) puts in its config: the server
 * listens on 127.0.0.1 only, whatever `network.lan` says.
 */
export const mcpUrl = (port: number): string => `http://127.0.0.1:${String(port)}${MCP_HTTP_PATH}`;

/** The name of the studio's CLI as an agent types it: the command the program puts on the user's PATH. */
export const AGENT_COMMAND = 'onart';

/**
 * Where the `onart` command stands: `registered` (on the user's PATH, so `onart` works in any terminal), `failed` (the program
 * could not put it there; the section says so and shows the absolute path), `none` (not tried yet, or a studio that never does:
 * a test's or an agent's).
 */
export const AGENT_COMMAND_STATES = ['registered', 'failed', 'none'] as const;
/** Where the `onart` command stands. */
export const AgentCommandStateSchema = z.enum(AGENT_COMMAND_STATES);
/** Where the `onart` command stands. */
export type AgentCommandState = z.infer<typeof AgentCommandStateSchema>;

/**
 * Where the studio's own CLI and skill really are, for the lines the «Агент» section tells an agent to run or copy: `cli` is the
 * absolute command line that runs the CLI (Node on its entry), which stands in for `onart` while `command` is not `registered`;
 * `skill` the skill's file (absent when the build carries none).
 */
export const AgentPathsSchema = z.object({
  cli: z.string().min(1),
  command: AgentCommandStateSchema,
  skill: z.string().min(1).optional(),
});
/** Where the studio's own CLI and skill are. */
export type AgentPaths = z.infer<typeof AgentPathsSchema>;

/**
 * `agent.status` (and the data of the `agent.mcp` event): the switch, where the server stands and the address. `url` is
 * always the address it listens on or would listen on, also while `off`, so the section can show it. One switch governs both
 * doors: a stdio `onart mcp` session is served only while `enabled`.
 */
export const AgentStatusSchema = z.object({
  /** The setting `agent.mcp.enabled`. */
  enabled: z.boolean(),
  state: AgentMcpStateSchema,
  /** The setting `agent.mcp.port`. */
  port: z.int().min(1).max(65_535),
  /** `http://127.0.0.1:<port>/mcp`. */
  url: z.string(),
  /** Present exactly when `state` is `failed`. */
  reason: AgentMcpFailureSchema.optional(),
  /** Where this studio's CLI and skill are; absent when the build carries no CLI (a packaged app, until it does). */
  paths: AgentPathsSchema.optional(),
});
/** Where the MCP server stands. */
export type AgentStatus = z.infer<typeof AgentStatusSchema>;

/** The `outcome` of a call that worked. */
export const AGENT_OUTCOME_OK = 'ok';

/**
 * The `outcome` of a call whose `--wait` ran out of time on the client's side (exit 3): every procedure answered, so only
 * the client can say so, through `agent.report`.
 */
export const AGENT_OUTCOME_WAIT_TIMED_OUT = 'WAIT_TIMED_OUT';

/** What a call came to: `ok`, an error code of the last error it hit, or `WAIT_TIMED_OUT` (reported by the client). */
export const AgentOutcomeSchema = z.union([
  z.literal(AGENT_OUTCOME_OK),
  z.literal(AGENT_OUTCOME_WAIT_TIMED_OUT),
  ErrorCodeSchema,
]);
/** What a call came to. */
export type AgentOutcome = z.infer<typeof AgentOutcomeSchema>;

/**
 * One row of the agents' call log: one agent call, however many procedures it made (a `onart run --wait` that polls is one
 * row). Never carries prompt text. `outcome` is the last procedure's: `ok` or its error code.
 */
export const AgentCallSchema = z.object({
  /** The row's order: newer calls have a larger `seq`; `agent.calls({ before })` pages by it. */
  seq: z.int().positive(),
  /** The `x-onart-call` value, or a number the studio made for a call that sent none. */
  id: z.string().min(1),
  /** When the call's first procedure began. */
  startedAt: TimestampSchema,
  /** When its last procedure ended. */
  endedAt: TimestampSchema,
  channel: AgentChannelSchema,
  /** The author's name (`agent:<project>`), else the client name (`cli`, `mcp`). */
  agent: z.string().min(1),
  /** The MCP tool's action or the CLI command (`generate.submit`, `run`); a call that sent none shows its first procedure. */
  action: z.string().min(1),
  /** How many procedure calls it made. */
  procedures: z.int().positive(),
  outcome: AgentOutcomeSchema,
  /** `endedAt` − `startedAt`, in milliseconds. */
  durationMs: z.int().nonnegative(),
  /** The turn the call made (`generate.submit`, `postprocess.run`), when it made one. */
  turnId: TurnIdSchema.nullable(),
});
/** One row of the agents' call log. */
export type AgentCall = z.infer<typeof AgentCallSchema>;

/** Why `settings.set` refuses a port for the MCP server that the contract lets through: it is the studio's or the engine's. */
export const AGENT_PORT_REFUSAL_REASONS = ['studio-port', 'engine-port'] as const;

/**
 * The typed `details` of the `INVALID_INPUT` that refuses `agent.mcp.port`: `key` is the key the call named (`agent.mcp.port`,
 * or `network.port` when the studio's new port would take the MCP server's), `reason` whose port it is. The ranges the contract
 * refuses (9223–9232, 9242, 9250–9254, 9260–9289) fail input validation instead, with oRPC's `issues`.
 */
export const AgentPortRefusalDetailsSchema = z.object({
  key: z.enum(['agent.mcp.port', 'network.port']),
  reason: z.enum(AGENT_PORT_REFUSAL_REASONS),
});
/** The typed `details` of a refused MCP port. */
export type AgentPortRefusalDetails = z.infer<typeof AgentPortRefusalDetailsSchema>;

/** The rows `agent.calls` answers at most in one page. */
export const AGENT_CALLS_PAGE_MAX = 100;

/** The rows the log keeps, and for how long (older and surplus rows are pruned on insert). */
export const AGENT_CALLS_KEEP = { rows: 2000, days: 30 } as const;

/** Input of `agent.calls`: the page after `before` (a `seq`; absent = the newest), at most `limit` rows. */
export const AgentCallsInputSchema = z.strictObject({
  before: z.int().positive().optional(),
  limit: z.int().min(1).max(AGENT_CALLS_PAGE_MAX).default(50),
});
/** Input of `agent.calls` (the side a client writes). */
export type AgentCallsInput = z.input<typeof AgentCallsInputSchema>;

/** Output of `agent.calls`: the page newest first, and whether older rows remain. */
export const AgentCallsResultSchema = z.object({
  calls: z.array(AgentCallSchema),
  /** True when a row older than the last of `calls` is kept: ask again with `before` = its `seq`. */
  more: z.boolean(),
});
/** Output of `agent.calls`. */
export type AgentCallsResult = z.infer<typeof AgentCallsResultSchema>;

/**
 * Input of `agent.report`: how the agent call named by the request's `x-onart-call` header ended on the client's
 * side, when that is a failure the studio did not see. Only a failure: `ok` is what the log already says.
 */
export const AgentReportInputSchema = z.strictObject({
  outcome: z.union([z.literal(AGENT_OUTCOME_WAIT_TIMED_OUT), ErrorCodeSchema]),
});
/** Input of `agent.report`. */
export type AgentReportInput = z.infer<typeof AgentReportInputSchema>;

/** Output of `agent.report`: whether the log's row changed. */
export const AgentReportResultSchema = z.object({ recorded: z.boolean() });
/** Output of `agent.report`. */
export type AgentReportResult = z.infer<typeof AgentReportResultSchema>;

/** Output of `agent.skill`: the `onart` skill agents of other projects read (`apps/cli/skill/onart/SKILL.md`), to copy or save. */
export const AgentSkillSchema = z.object({
  /** The skill's folder name, `onart`: the file is saved as `<name>/SKILL.md`. */
  name: z.string().min(1),
  /** The file's whole text. */
  text: z.string().min(1),
});
/** Output of `agent.skill`. */
export type AgentSkill = z.infer<typeof AgentSkillSchema>;

/** The parts of an `x-onart-call` value. */
export interface CallHeader {
  readonly channel: AgentChannel;
  /** The tool's action or CLI command: letters, digits, `.`, `_`, `-`; starts with a letter; at most 64. */
  readonly action: string;
  /** The call's own id: letters, digits and `-`, 8 to 64 characters (a UUID). */
  readonly uuid: string;
}

const CALL_HEADER_PATTERN = /^(mcp|cli):([A-Za-z][A-Za-z0-9._-]{0,63}):([A-Za-z0-9-]{8,64})$/;

/**
 * Reads an `x-onart-call` value (`<channel>:<action>:<uuid>`); `undefined` for anything that does not fit, so a
 * garbled header is no row of its own. Whitespace around it is ignored.
 */
export const parseCallHeader = (value: string | undefined): CallHeader | undefined => {
  const match = CALL_HEADER_PATTERN.exec(value?.trim() ?? '');
  return match === null
    ? undefined
    : { channel: match[1] === 'mcp' ? 'mcp' : 'cli', action: match[2] ?? '', uuid: match[3] ?? '' };
};

/** Writes the `x-onart-call` value of one agent call; the inverse of {@link parseCallHeader}. */
export const callHeader = (header: CallHeader): string =>
  `${header.channel}:${header.action}:${header.uuid}`;

/** The longest agent name the log keeps. */
export const AGENT_NAME_MAX = 64;

/**
 * An `x-onart-agent` value as the log keeps it: control characters dropped, trimmed, cut at {@link AGENT_NAME_MAX};
 * `undefined` for nothing left. The name is the agent's own word, shown as text only.
 */
export const cleanAgentName = (value: string | undefined): string | undefined => {
  let printable = '';
  for (const char of value ?? '') {
    const code = char.codePointAt(0) ?? 0;
    printable += code > 0x1f && code !== 0x7f ? char : '';
  }
  const text = printable.trim();
  return text === '' ? undefined : text.slice(0, AGENT_NAME_MAX);
};

/**
 * The author an agent's own name makes: the `x-onart-agent` header, or the client name its call carries. `agent:<name>` as
 * it stands, else the name lower-cased with every run of other characters turned into `-` (`Claude Code` →
 * `agent:claude-code`). `undefined` for no name or nothing usable, so the caller falls back to its default author.
 */
export const authorOfName = (name: string | undefined): AgentAuthor | undefined => {
  if (name === undefined) {
    return undefined;
  }
  const given = AgentAuthorSchema.safeParse(name.trim());
  if (given.success) {
    return given.data;
  }
  const slug = name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '');
  const named = AgentAuthorSchema.safeParse(`agent:${slug}`);
  return named.success ? named.data : undefined;
};
