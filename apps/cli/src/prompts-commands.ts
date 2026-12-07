import {
  AREA_KINDS,
  PROMPT_TEXT_KEYS,
  PromptTextsSchema,
  SettingsSetResultSchema,
  STANDARD_PROMPT_PROFILE,
} from '@onart/contracts';

import { invalidInput } from './failure.ts';
import { findProfile } from './prompt-profiles.ts';
import { ask, askChange, succeed } from './studio-call.ts';
import { findWorkspace } from './workspace-commands.ts';

import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type {
  AreaKind,
  PromptProfileId,
  PromptProfilePatch,
  PromptTextKey,
  PromptTexts,
  PromptWorkspaceKey,
} from '@onart/contracts';

/** The words a person gives an area kind's switch: the kinds' own names, and `fix` for the area edit. */
const ROUTE_KINDS: Readonly<Record<string, AreaKind>> = {
  ...Object.fromEntries(AREA_KINDS.map((kind) => [kind, kind])),
  fix: 'edit',
};

/**
 * What `onart prompts` and the MCP `studio` action `prompts` were given: the `mode` (absent: all nine texts: the assistant's six modes
 * and the area kinds' `areaRemove`, `areaFix`, `areaDetail`), and either the new `text` (already read from the option or the file) or
 * `reset`; `profile` (a name or an id; absent: the profile `workspace` uses, else `standard`) whose texts are read or changed; `route`
 * (`<kind>=on|off`, kinds `remove`, `fix`, `detail`) that profile's switches; `use` (a profile) with `workspace` (a workspace's name):
 * that workspace takes the profile.
 */
export interface PromptsFlags {
  readonly mode?: string | undefined;
  readonly text?: string | undefined;
  readonly reset?: boolean | undefined;
  readonly workspace?: string | undefined;
  readonly profile?: string | undefined;
  readonly use?: string | undefined;
  readonly route?: readonly string[] | undefined;
}

const isMode = (value: string): value is PromptTextKey =>
  (PROMPT_TEXT_KEYS as readonly string[]).includes(value);

/** The flags after the checks that need no studio: the mode is known, a text change names its mode and exactly one of text and reset, the routes are read. */
interface CheckedPrompts {
  readonly mode: PromptTextKey | undefined;
  readonly text: string | undefined;
  readonly reset: boolean;
  readonly routes: Partial<Record<AreaKind, boolean>>;
}

/** One `--route <kind>=on|off` as a kind and its switch; a string that names neither is the refusal's text. */
function routeOf(item: string): [AreaKind, boolean] | string {
  const [word = '', state = ''] = item.split('=');
  const kind = ROUTE_KINDS[word.trim()];
  const on = state.trim() === 'on' ? true : state.trim() === 'off' ? false : undefined;
  return kind === undefined || on === undefined
    ? `--route is <kind>=on|off, the kind one of ${Object.keys(ROUTE_KINDS).join(', ')}: "${item}"`
    : [kind, on];
}

/** What is wrong with the mode and its text; `undefined` when nothing is. */
function textRefusal({ mode, text, reset }: PromptsFlags): string | undefined {
  const checks: readonly (readonly [boolean, string])[] = [
    [
      mode !== undefined && !isMode(mode),
      `unknown mode "${String(mode)}": one of ${PROMPT_TEXT_KEYS.join(', ')}`,
    ],
    [
      mode === undefined && (text !== undefined || reset === true),
      `name the mode whose text changes: ${PROMPT_TEXT_KEYS.join(', ')}`,
    ],
    [text !== undefined && reset === true, 'give a new text or --reset, not both'],
    [text?.trim() === '', 'the text is empty: use --reset to bring the shipped text back'],
  ];
  return checks.find(([wrong]) => wrong)?.[1];
}

/** What is wrong with the profile, the workspace and `--use`; `undefined` when nothing is. */
function profileRefusal(flags: PromptsFlags): string | undefined {
  const { text, reset, workspace, profile, use, route = [] } = flags;
  const changes = text !== undefined || reset === true || route.length > 0;
  const checks: readonly (readonly [boolean, string])[] = [
    [
      use !== undefined && workspace === undefined,
      '--use names the workspace that takes the profile: --workspace <name>',
    ],
    [
      use !== undefined && (profile !== undefined || changes),
      '--use only gives the workspace a profile: change texts and routes in a call of their own',
    ],
    [
      use === undefined && profile !== undefined && workspace !== undefined,
      'give --profile or --workspace, not both',
    ],
  ];
  return checks.find(([wrong]) => wrong)?.[1];
}

/** What is wrong with the flags before any call, in the order a reader fixes them; `undefined` when nothing is. */
function refusalOf(flags: PromptsFlags): string | undefined {
  const badRoute = (flags.route ?? [])
    .map(routeOf)
    .find((parsed): parsed is string => typeof parsed === 'string');
  return textRefusal(flags) ?? profileRefusal(flags) ?? badRoute;
}

function checkFlags(flags: PromptsFlags): CheckedPrompts | CliFailure {
  const refusal = refusalOf(flags);
  if (refusal !== undefined) {
    return invalidInput(refusal);
  }
  const routes = Object.fromEntries(
    (flags.route ?? []).flatMap((item) => {
      const parsed = routeOf(item);
      return typeof parsed === 'string' ? [] : [parsed];
    }),
  );
  return {
    mode: flags.mode as PromptTextKey | undefined,
    text: flags.text,
    reset: flags.reset === true,
    routes,
  };
}

/** The key of the workspace a call names: the id of the workspace called that. */
async function keyOf(
  ctx: StudioContext,
  workspace: string | undefined,
): Promise<PromptWorkspaceKey | undefined> {
  return workspace === undefined ? undefined : (await findWorkspace(ctx, workspace)).id;
}

/** The profile's change a call stands for: the mode's text (empty brings the shipped one back) and the switches. */
function profileChange({ mode, text, reset, routes }: CheckedPrompts): PromptProfilePatch {
  const changesText = mode !== undefined && (text !== undefined || reset);
  const texts = changesText ? { [mode]: text ?? '' } : {};
  return { ...texts, ...(Object.keys(routes).length === 0 ? {} : { routes }) };
}

/** Reads the texts of a profile, or of the one a workspace uses, or `standard`. */
function textsOf(
  ctx: StudioContext,
  of: { profile: PromptProfileId } | { workspace: PromptWorkspaceKey } | undefined,
): Promise<PromptTexts> {
  return ask(ctx, 'settings.prompts', PromptTextsSchema, (client, options) =>
    client.settings.prompts(of, options),
  );
}

/** The answer of a read or a change: the profile's texts, switches and users, or the one mode's view. */
function answerOf(
  checked: CheckedPrompts,
  key: PromptWorkspaceKey | undefined,
  { profile, texts, routes, pictures, usedBy }: PromptTexts,
  changed: string | undefined,
): CliOutcome {
  const { mode, text, reset } = checked;
  const where = { profile, ...(key === undefined ? {} : { workspace: key }), usedBy };
  if (mode === undefined) {
    return succeed(
      { ...where, routes, pictures, prompts: texts },
      changed ?? `the texts of the profile ${profile}, per mode`,
    );
  }
  const view = texts[mode];
  const set = reset ? 'back to the shipped text' : 'text set, used from the next call';
  const read = view.source === 'departure' ? 'a text of its own' : 'the shipped text';
  return succeed(
    { ...where, mode, ...view },
    `${mode}: ${text !== undefined || reset ? set : read}`,
  );
}

/**
 * `onart prompts [mode]`: the texts of a prompt profile, `{ profile, usedBy, routes, pictures, prompts: { create, edit, describe, area,
 * remove, detail, areaRemove, areaFix, areaDetail } }`, or for one mode `{ profile, mode, text, source }` (`source`: `shipped` or
 * `departure`). The profile is `--profile <name|id>`, the one `--workspace <name>` uses, or `standard`. With `text` the mode's text is
 * set (live, the next helper call of a workspace on that profile uses it); with `reset` the shipped text comes back; `--route
 * <kind>=on|off` flips whether the assistant writes that area kind's prompt when the area has no text and no «Задум»; `--use <profile>
 * --workspace <name>` has the workspace use the profile (`standard` puts it back). The studio adds the role, the input and answer formats,
 * the model's rules and the LoRA and negative rules itself, so no text can stop the answer parsing. Nothing is sent on a bad option.
 */
export async function promptsCommand(ctx: StudioContext, flags: PromptsFlags): Promise<CliOutcome> {
  const checked = checkFlags(flags);
  if ('error' in checked) {
    return checked;
  }
  const key = await keyOf(ctx, flags.workspace);
  if (flags.use !== undefined && key !== undefined) {
    const used = await findProfile(ctx, flags.use);
    await askChange(ctx, 'settings.set', SettingsSetResultSchema, (client, options) =>
      client.settings.set(
        { prompts: { assign: { [key]: used.id === STANDARD_PROMPT_PROFILE ? null : used.id } } },
        options,
      ),
    );
    return answerOf(
      checked,
      key,
      await textsOf(ctx, { workspace: key }),
      `${key} uses ${used.name}`,
    );
  }
  const change = profileChange(checked);
  if (Object.keys(change).length === 0) {
    const read =
      flags.profile === undefined
        ? key === undefined
          ? undefined
          : { workspace: key }
        : { profile: (await findProfile(ctx, flags.profile)).id };
    return answerOf(checked, key, await textsOf(ctx, read), undefined);
  }
  // a change lands on the profile named, else the one the workspace uses, else `standard`
  const target =
    flags.profile === undefined
      ? key === undefined
        ? STANDARD_PROMPT_PROFILE
        : (await textsOf(ctx, { workspace: key })).profile
      : (await findProfile(ctx, flags.profile)).id;
  await askChange(ctx, 'settings.set', SettingsSetResultSchema, (client, options) =>
    client.settings.set({ prompts: { profiles: { [target]: change } } }, options),
  );
  return answerOf(
    checked,
    key,
    await textsOf(ctx, { profile: target }),
    `${target} changed, live from the next call`,
  );
}
