import { REMOTE_PROVIDER_IDS } from '@onart/contracts';

import type { Provider, RemoteProviderId } from '@onart/contracts';

/**
 * The agent tools a person may connect to Onart, by the ids of the agent table (`widgets/c-settings-agent`), each with a mark in `c-provider-logo`'s set (the one owner of brand marks):
 * the two rows of one vendor (Copilot's, Claude's) share its mark; `other` is the generic agent.
 */
const AGENT_MARKS = [
  'claude-code',
  'codex',
  'copilot-vscode',
  'copilot-cli',
  'cursor',
  'gemini',
  'antigravity',
  'windsurf',
  'cline',
  'roo',
  'zed',
  'opencode',
  'qwen',
  'kiro',
  'junie',
  'amp',
  'goose',
  'warp',
  'claude-desktop',
  'other',
] as const;

/** One agent tool's mark. */
export type AgentMark = (typeof AGENT_MARKS)[number];

/** What `c-provider-logo` draws: where a catalog's list comes from, the agent tool a person connects, or the server that runs a model (`RemoteProviderId`). */
export type BrandMark = Provider | AgentMark | RemoteProviderId;

/** Whether `mark` is an agent tool's, not a provider's. */
export const isAgentMark = (mark: BrandMark): mark is AgentMark =>
  (AGENT_MARKS as readonly string[]).includes(mark);

/** Whether `mark` is a server that runs a model for the studio (fal). */
export const isRemoteMark = (mark: BrandMark): mark is RemoteProviderId =>
  (REMOTE_PROVIDER_IDS as readonly string[]).includes(mark);
