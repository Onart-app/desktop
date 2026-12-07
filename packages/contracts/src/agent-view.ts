/**
 * What an agent client may know of the anonymous session. For an agent the session does not exist: its procedures are unknown
 * procedures, its set of the assistant's texts is a key nobody has, and no schema an agent reads lists either. The user's clients
 * (the SPA, the owner door) use the contract's schemas and procedures as they are.
 */

import { ANONYMOUS_PROMPTS_KEY, PromptTextsInputSchema } from './prompt-settings.ts';
import { SettingsSetInputSchema } from './settings.ts';

/** The groups of procedures that exist for the user's clients alone: an agent's call of one is answered as a call of an unknown procedure. */
const HIDDEN_FROM_AGENTS: readonly string[] = ['anonymous'];

/** Whether the dotted procedure `name` is in a group an agent never sees (`anonymous.start`). */
export const hiddenFromAgents = (name: string): boolean =>
  HIDDEN_FROM_AGENTS.includes(name.split('.')[0] ?? '');

/** One thing wrong in an input, as the studio and the CLI both report it: where, and what. */
export interface InputIssue {
  readonly path: readonly string[];
  readonly message: string;
}

/** A name no key schema accepts, standing in for the anonymous key while the schema judges the call. */
const NO_SUCH_KEY = `${ANONYMOUS_PROMPTS_KEY}\u0000`;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** `input` with the anonymous key of the `prompts.assign` of a `settings.set`, or the `workspace` of a `settings.prompts`, swapped for {@link NO_SUCH_KEY}; `undefined` when the call names none. */
const withKeySwapped = (procedure: string, input: unknown): unknown => {
  if (procedure === 'settings.prompts') {
    return isObject(input) && input.workspace === ANONYMOUS_PROMPTS_KEY
      ? { ...input, workspace: NO_SUCH_KEY }
      : undefined;
  }
  const prompts = procedure === 'settings.set' && isObject(input) ? input.prompts : undefined;
  if (
    !isObject(input) ||
    !isObject(prompts) ||
    !isObject(prompts.assign) ||
    !Object.hasOwn(prompts.assign, ANONYMOUS_PROMPTS_KEY)
  ) {
    return undefined;
  }
  const assign = Object.fromEntries(
    Object.entries(prompts.assign).map(([key, profile]) => [
      key === ANONYMOUS_PROMPTS_KEY ? NO_SUCH_KEY : key,
      profile,
    ]),
  );
  return { ...input, prompts: { ...prompts, assign } };
};

/**
 * What a call of an agent that names the anonymous session's set is answered with: the issues the same call gets when it names a key
 * no one has (`settings.prompts` of an unknown `workspace`, `settings.set` with an unknown key in `prompts.assign`), the key
 * echoed as written. `undefined` when the call names no such key. The caller refuses before anything is read or written.
 */
export const anonymousPromptsIssues = (
  procedure: string,
  input: unknown,
): InputIssue[] | undefined => {
  const swapped = withKeySwapped(procedure, input);
  if (swapped === undefined) {
    return undefined;
  }
  const schema = procedure === 'settings.prompts' ? PromptTextsInputSchema : SettingsSetInputSchema;
  const parsed = schema.safeParse(swapped);
  if (parsed.success) {
    // a schema that took the stand-in would let the call through: refuse it plainly instead
    return [{ path: [], message: 'Invalid input' }];
  }
  return parsed.error.issues.map((issue) => ({
    path: issue.path.map((key) =>
      String(key) === NO_SUCH_KEY ? ANONYMOUS_PROMPTS_KEY : String(key),
    ),
    message: issue.message,
  }));
};

/**
 * A JSON Schema of an input (the shape `onart api --list` and the skill print) without the anonymous key: its `const` branch leaves
 * every `anyOf`, and an `anyOf` left with one branch becomes that branch. Returns a copy.
 */
export const withoutAnonymousPromptsKey = (node: unknown): unknown => {
  if (Array.isArray(node)) {
    return node.map(withoutAnonymousPromptsKey);
  }
  if (!isObject(node)) {
    return node;
  }
  const branches = Array.isArray(node.anyOf)
    ? node.anyOf.filter((branch) => !(isObject(branch) && branch.const === ANONYMOUS_PROMPTS_KEY))
    : undefined;
  if (branches?.length === 1 && Object.keys(node).length === 1) {
    return withoutAnonymousPromptsKey(branches[0]);
  }
  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [
      key,
      withoutAnonymousPromptsKey(key === 'anyOf' && branches !== undefined ? branches : value),
    ]),
  );
};
