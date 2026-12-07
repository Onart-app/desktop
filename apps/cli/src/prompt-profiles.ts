import {
  ID_RANDOM_LENGTH,
  PROMPT_PROFILE_NAME_MAX,
  promptProfileIdOf,
  SettingsGetResultSchema,
  SettingsSetResultSchema,
  STANDARD_PROMPT_PROFILE,
} from '@onart/contracts';

import { CliAbort, invalidInput, notFound } from './failure.ts';
import { ask, askChange, succeed } from './studio-call.ts';
import { studioWorkspaces } from './workspace-commands.ts';

import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { PromptProfileId, SettingsSetInput } from '@onart/contracts';

/** The actions of `onart prompts profiles`. */
export const PROFILE_ACTIONS = ['list', 'new', 'rename', 'copy', 'delete'] as const;
/** One action of `onart prompts profiles`. */
type ProfileAction = (typeof PROFILE_ACTIONS)[number];

/** What `onart prompts profiles <action>` was given: the profile it acts on (a name or an id), a name, and for `new` the profile it starts from. */
export interface ProfilesFlags {
  readonly action: string | undefined;
  readonly profile?: string | undefined;
  readonly name?: string | undefined;
  readonly from?: string | undefined;
}

/**
 * The words after `onart prompts profiles <action>` as the action's arguments: `new <name>`, `rename <profile> <name>`,
 * `copy <profile> [name]`, `delete <profile>`.
 */
export function profilesArgs(action: string, words: readonly string[]): ProfilesFlags {
  const [first, second] = words;
  return action === 'new' ? { action, name: first } : { action, profile: first, name: second };
}

/** One profile as the list shows it: its id, its name (`standard` for the built-in) and who uses it, by workspace name. */
interface ProfileRow {
  readonly id: PromptProfileId;
  readonly name: string;
  readonly usedBy: string[];
}

/** The profiles the studio holds, `standard` first, with the workspaces that use each. */
async function promptProfiles(ctx: StudioContext): Promise<ProfileRow[]> {
  const [settings, workspaces] = await Promise.all([
    ask(ctx, 'settings.get', SettingsGetResultSchema, (client, options) =>
      client.settings.get(undefined, options),
    ),
    studioWorkspaces(ctx),
  ]);
  const { profiles = {}, assign = {} } = settings.prompts ?? {};
  const users = (id: PromptProfileId): string[] =>
    workspaces
      .filter((one) => (assign[one.id] ?? STANDARD_PROMPT_PROFILE) === id)
      .map((one) => one.name);
  const made = Object.entries(profiles).flatMap(
    ([id, profile]): { id: PromptProfileId; name: string }[] =>
      id === STANDARD_PROMPT_PROFILE
        ? []
        : [{ id: id as PromptProfileId, name: profile?.name ?? id }],
  );
  const all: { id: PromptProfileId; name: string }[] = [
    { id: STANDARD_PROMPT_PROFILE, name: STANDARD_PROMPT_PROFILE },
    ...made,
  ];
  return all.map((row) => ({ ...row, usedBy: users(row.id) }));
}

/**
 * The profile `reference` names: its id, or its name in any letter case.
 * @throws {CliAbort} `NOT_FOUND` naming the profiles there are, or `INVALID_INPUT` when two profiles share the name (the id says which).
 */
export async function findProfile(ctx: StudioContext, reference: string): Promise<ProfileRow> {
  const rows = await promptProfiles(ctx);
  const byId = rows.find((row) => row.id === reference);
  if (byId !== undefined) {
    return byId;
  }
  const named = rows.filter((row) => row.name.toLowerCase() === reference.trim().toLowerCase());
  const [only, ...others] = named;
  if (only === undefined) {
    const known = rows.map((row) => row.name).join(', ');
    throw new CliAbort(
      notFound(`No prompt profile "${reference}"; known: ${known}`, { profile: reference }),
    );
  }
  if (others.length > 0) {
    const ids = named.map((row) => row.id).join(', ');
    throw new CliAbort(
      invalidInput(`"${reference}" names ${String(named.length)} profiles: give an id (${ids})`),
    );
  }
  return only;
}

/** A new id of a profile: the prefix and the random part of the id alphabet. */
function newProfileId(): PromptProfileId {
  return promptProfileIdOf(crypto.getRandomValues(new Uint8Array(ID_RANDOM_LENGTH)));
}

/** The actions that take a name, and the ones that act on a profile that is already there. */
const NEEDS_NAME: ReadonlySet<ProfileAction> = new Set(['new', 'rename']);
const NEEDS_PROFILE: ReadonlySet<ProfileAction> = new Set(['rename', 'copy', 'delete']);

/** What is wrong with the arguments of an action before any call; `undefined` when nothing is. */
function refusalOf(action: ProfileAction, flags: ProfilesFlags): CliFailure | undefined {
  const name = flags.name?.trim();
  if (NEEDS_PROFILE.has(action) && flags.profile === undefined) {
    return invalidInput(`profiles ${action} names the profile it acts on`);
  }
  if (NEEDS_NAME.has(action) && (name === undefined || name === '')) {
    return invalidInput(`profiles ${action} needs a name`);
  }
  if (name !== undefined && name.length > PROMPT_PROFILE_NAME_MAX) {
    return invalidInput(
      `a profile's name is at most ${String(PROMPT_PROFILE_NAME_MAX)} characters`,
    );
  }
  return undefined;
}

/** One profile's change: its name and the profile it starts from (a new one), or `null` for a deletion. */
type ProfileChange = { name: string; copyOf?: PromptProfileId } | null;

/** The `settings.set` of one profile's change. */
const profileInput = (id: PromptProfileId, change: ProfileChange): SettingsSetInput => ({
  prompts: { profiles: { [id]: change } },
});

/** What an action does: the profile it changes and the change, or the refusal. */
async function planOf(
  ctx: StudioContext,
  action: Exclude<ProfileAction, 'list'>,
  flags: ProfilesFlags,
): Promise<{ id: PromptProfileId; change: ProfileChange } | CliFailure> {
  const name = flags.name?.trim() ?? '';
  if (action === 'new') {
    const source = flags.from === undefined ? undefined : await findProfile(ctx, flags.from);
    return { id: newProfileId(), change: { name, ...(source && { copyOf: source.id }) } };
  }
  const subject = flags.profile === undefined ? undefined : await findProfile(ctx, flags.profile);
  if (subject === undefined) {
    return invalidInput(`profiles ${action} names the profile it acts on`);
  }
  if (action === 'copy') {
    const named = name === '' ? `${subject.name} 2` : name;
    return { id: newProfileId(), change: { name: named, copyOf: subject.id } };
  }
  if (subject.id === STANDARD_PROMPT_PROFILE) {
    return invalidInput(`the standard profile cannot be ${action}d`);
  }
  return { id: subject.id, change: action === 'delete' ? null : { name } };
}

/**
 * `onart prompts profiles list | new <name> [--from <profile>] | rename <profile> <name> | copy <profile> [name] | delete <profile>`:
 * the named sets of the assistant's and the image model's texts. `new` starts from the shipped texts (or a copy of `--from`); `copy`
 * names the copy «<name> 2» unless given one; `delete` moves the profile's workspaces to `standard`, which is never renamed or deleted.
 * Answers `{ profiles }` (id, name, the workspaces that use it) or the profile acted on.
 */
export async function profilesCommand(
  ctx: StudioContext,
  flags: ProfilesFlags,
): Promise<CliOutcome> {
  const action = PROFILE_ACTIONS.find((one) => one === flags.action);
  if (action === undefined) {
    return invalidInput(`profiles: one of ${PROFILE_ACTIONS.join(', ')}`);
  }
  const refusal = refusalOf(action, flags);
  if (refusal !== undefined) {
    return refusal;
  }
  if (action === 'list') {
    const profiles = await promptProfiles(ctx);
    return succeed({ profiles }, profiles.map((row) => row.name).join(', '));
  }
  const planned = await planOf(ctx, action, flags);
  if ('error' in planned) {
    return planned;
  }
  const { id, change } = planned;
  await askChange(ctx, 'settings.set', SettingsSetResultSchema, (client, options) =>
    client.settings.set(profileInput(id, change), options),
  );
  const now = (await promptProfiles(ctx)).find((row) => row.id === id);
  return succeed(now === undefined ? { deleted: id } : { profile: now }, `${action}: ${id}`);
}
