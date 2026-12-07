import type { Author } from '@onart/contracts';

/** The user's jobs run before an agent's. */
const USER_PRIORITY = 10;
/** The default priority of an agent's jobs. */
const AGENT_PRIORITY = 5;

/** The default job priority of an author: user 10, any agent 5. */
export const priorityFor = (author: Author): number =>
  author === 'user' ? USER_PRIORITY : AGENT_PRIORITY;
