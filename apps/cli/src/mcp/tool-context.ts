import { withStudio } from '../studio-call.ts';

import type { CallIdentity } from '../call-identity.ts';
import type { CliEnvironment } from '../environment.ts';
import type { CliOutcome, StudioContext, StudioOptions } from '../studio-call.ts';
import type { Progress } from './progress.ts';
import type { AgentAuthor } from '@onart/contracts';
import type { ToolAnnotations } from '@modelcontextprotocol/server';
import type { z } from 'zod';

/** What a tool handler works with: one per call. */
export interface ToolContext {
  readonly io: CliEnvironment;
  /** The bound of one studio call (`onart mcp --timeout`, 3000 ms). */
  readonly timeoutMs: number;
  /** The author a call that names none signs with (`author.ts`). */
  readonly author: AgentAuthor;
  /** Fires when the client cancels the call: the wait ends at once, the jobs keep running. */
  readonly signal: AbortSignal;
  /** Set only when the client gave a progress token. */
  readonly progress: Progress | undefined;
  /** Who is calling and which call this is: sent with every studio request of the call. Unset in handler tests. */
  readonly identity?: CallIdentity;
}

/** The `withStudio` options of a tool call: client `mcp`, the call's identity, its signal, stderr, the progress hook. */
function studioOptions(tool: ToolContext): StudioOptions {
  return {
    client: 'mcp',
    author: tool.author,
    ...(tool.identity && { identity: tool.identity }),
    signal: tool.signal,
    log: (line) => {
      tool.io.stderr(`${line}\n`);
    },
    ...(tool.progress && { onJobs: tool.progress.onJobs }),
  };
}

/** Locates the studio for this call (a restarted studio on another port is found) and runs `command`. */
export const onStudio = (
  tool: ToolContext,
  command: (ctx: StudioContext) => Promise<CliOutcome>,
  extra?: Pick<StudioOptions, 'confirmed'>,
): Promise<CliOutcome> =>
  withStudio(tool.io, tool.timeoutMs, command, { ...studioOptions(tool), ...extra });

/** A tool as the registry holds it (`server.ts`). */
export interface ToolDefinition {
  /** `snake_case`; Claude Code shows it as `mcp__onart__<name>`. */
  readonly name: string;
  readonly title: string;
  /** One purpose and its one gotcha. */
  readonly description: string;
  /** A flat object, never a root `anyOf` (Claude Code drops those); every field `.describe()`d. */
  readonly input: z.ZodObject;
  readonly annotations: ToolAnnotations;
  /**
   * The call log's action for a call, when it is not the tool and its `action` field (`api_read` logs `api.<procedure>`);
   * `args` is the validated input.
   */
  readonly callAction?: (args: never) => string;
  /** The input here is already checked by `input`; a handler still refuses what its action does not take. */
  readonly run: (input: unknown, tool: ToolContext) => Promise<CliOutcome>;
}

/**
 * Builds a registry entry from a typed handler: the SDK validates the call against `input` before
 * `run`, so the cast below only names what that validation proved.
 */
export function defineTool<Shape extends z.ZodObject>(
  definition: Omit<ToolDefinition, 'input' | 'run' | 'callAction'> & {
    readonly input: Shape;
    readonly callAction?: (input: z.infer<Shape>) => string;
    readonly run: (input: z.infer<Shape>, tool: ToolContext) => Promise<CliOutcome>;
  },
): ToolDefinition {
  const { callAction, ...rest } = definition;
  return {
    ...rest,
    ...(callAction && { callAction }),
    run: (input, tool) => definition.run(input as z.infer<Shape>, tool),
  };
}
