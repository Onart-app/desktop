/**
 * The shapes the agent API passes around: a request after the transport has
 * judged it, a response before it is written, and the tier an instance runs in.
 */

/** `lead`: the user's own window (slot 0), look routes only. `agent`: an agent instance (slots 1-9). */
export type AgentTier = 'lead' | 'agent';

/** One request, parsed by the transport. Nothing here is trusted beyond its shape. */
export interface AgentRequest {
  readonly method: string;
  /** The path without the query. */
  readonly path: string;
  readonly query: URLSearchParams;
  /** The parsed JSON body; undefined when the request had none. */
  readonly body: unknown;
  /** The `x-onart-agent` header; undefined when absent. */
  readonly caller: string | undefined;
  /** Whether the request carried the owner token (`x-onart-agent-owner`). */
  readonly owner: boolean;
}

/** One answer, before the transport writes it. */
export interface AgentResponse {
  readonly status: number;
  readonly contentType: string;
  /** A string is UTF-8 JSON; bytes are a PNG. */
  readonly body: string | Uint8Array;
  readonly headers?: Readonly<Record<string, string>>;
}
