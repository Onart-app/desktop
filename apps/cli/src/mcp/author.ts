import { AgentAuthorSchema, authorOfName } from '@onart/contracts';

import { invalidInput } from '../failure.ts';

import type { CliFailure } from '../failure.ts';
import type { AgentAuthor } from '@onart/contracts';

/** The author when neither a call nor `onart mcp --author` names one and no project folder is known. */
const FALLBACK_AUTHOR: AgentAuthor = 'agent:mcp';

/** The last path segment of a Windows or Linux path, ignoring trailing separators. */
const baseName = (path: string): string =>
  path.split(/[\\/]+/).findLast((part) => part !== '') ?? '';

/**
 * The author an agent signs with when its call names none: `--author`, else
 * `agent:<slug of basename($CLAUDE_PROJECT_DIR)>` (Claude Code sets it for the server, so the user's
 * feed shows which project's agent made a frame), else `agent:mcp`.
 * @throws {RangeError} when `--author` is not an agent name (`agent:<name>`; never `user`).
 */
export function defaultAuthor(
  env: Readonly<Record<string, string | undefined>>,
  flag?: string,
): AgentAuthor {
  if (flag !== undefined) {
    const given = AgentAuthorSchema.safeParse(flag);
    if (!given.success) {
      throw new RangeError(`--author "${flag}" is not an agent name: use agent:<name>`);
    }
    return given.data;
  }
  return authorOfName(baseName(env.CLAUDE_PROJECT_DIR ?? '')) ?? FALLBACK_AUTHOR;
}

/**
 * The author of one call: the call's `author` field when given, else the server's default.
 * An agent never signs as the user (`AgentAuthorSchema`, not `AuthorSchema`).
 */
export function authorOf(
  fallback: AgentAuthor,
  given: string | undefined,
): AgentAuthor | CliFailure {
  if (given === undefined) {
    return fallback;
  }
  const author = AgentAuthorSchema.safeParse(given);
  return author.success
    ? author.data
    : invalidInput(`author "${given}" is not an agent name: use agent:<name> (never "user")`, {
        author: given,
      });
}
