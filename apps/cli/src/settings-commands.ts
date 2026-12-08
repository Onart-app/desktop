import {
  isRecord,
  SETTING_KEYS,
  SettingsGetResultSchema,
  SettingsSetInputSchema,
  SettingsSetResultSchema,
} from '@onart/contracts';

import { inputTypeAt } from './api-help.ts';
import { invalidInput, invalidSchema, isRangeIssue, notFound } from './failure.ts';
import { ask, askChange, succeed } from './studio-call.ts';

import type { CliFailure, SchemaIssue } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';

/** The keys that hold a secret: never printed, only said to be set. */
const SECRET_KEY = /(^|\.)(apiKey|password|secret|token|hash)$/i;

/** The keys whose value carries a key typed with it (a server's, a service's, a source's): a refusal never repeats the value. */
const CARRIES_KEY =
  /^(llm\.(connect|serverKey)|cloud\.(connect|connectionKey|keys\..+)|sourceKeys\..+)$/;

/** Whether what is typed for `key` is, or holds, a secret. */
const typedSecret = (key: string): boolean => SECRET_KEY.test(key) || CARRIES_KEY.test(key);

/** The flags that say whether a secret is stored: the settings answer them in place of the secret. */
const SET_FLAGS = ['llm.apiKeySet', 'sourceKeys.huggingfaceSet', 'sourceKeys.civitaiSet'] as const;

/** What a secret reads as in the answers. */
const HIDDEN = 'hidden';

/** The value at a dotted `key` of `settings`, or undefined when a part of the path is missing. */
function valueAt(settings: unknown, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((at, part) => (isRecord(at) ? at[part] : undefined), settings);
}

/**
 * The settings as a flat object of dotted keys, one per key `settings.set` takes (`llm.baseUrl`, `memory.autoLoad.llm`…), plus
 * the `...Set` flags (`llm.apiKeySet`, `sourceKeys.huggingfaceSet`); a secret reads `hidden`.
 */
function flatSettings(settings: unknown): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  for (const key of [...SETTING_KEYS, ...SET_FLAGS]) {
    const value = valueAt(settings, key);
    if (value !== undefined) {
      flat[key] = SECRET_KEY.test(key) ? HIDDEN : value;
    }
  }
  return flat;
}

/** The settings of `settings.get` as flat dotted keys. */
async function flatFromStudio(ctx: StudioContext): Promise<Record<string, unknown>> {
  const settings = await ask(ctx, 'settings.get', SettingsGetResultSchema, (client, options) =>
    client.settings.get(undefined, options),
  );
  return flatSettings(settings);
}

/** `onart settings [key]` (`settings.get`): every setting as a flat object of dotted keys; a key or a section (`llm`) narrows it. */
export async function settingsCommand(
  ctx: StudioContext,
  key: string | undefined,
): Promise<CliOutcome> {
  const flat = await flatFromStudio(ctx);
  if (key === undefined) {
    return succeed(flat, `${String(Object.keys(flat).length)} setting(s)`);
  }
  const found = Object.entries(flat).filter(([name]) => name === key || name.startsWith(`${key}.`));
  const sections = [...new Set(Object.keys(flat).map((name) => name.split('.')[0]))];
  return found.length === 0
    ? notFound(`No setting "${key}"; the sections: ${sections.join(', ')}`, { key })
    : succeed(Object.fromEntries(found), key);
}

/** The value of `onart settings set`: JSON when it reads as JSON (`true`, `3`, `["a"]`, `{"x":1}`), else the text as it is. */
export function settingValue(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // not JSON: the text itself is the value
    return text;
  }
}

/** The `settings.set` input that changes the dotted `key` to `value`: `llm.local.active` is `{ llm: { local: { active } } }`. */
const patchOf = (key: string, value: unknown): Record<string, unknown> =>
  key
    .split('.')
    .reverse()
    .reduce<unknown>((inner, part) => ({ [part]: inner }), value) as Record<string, unknown>;

/**
 * The failure of a value `settings.set` would refuse: a value outside its range (or a rule the schema words, as a reserved port)
 * answers with the key, the value and the schema's own words for the range (`Too small: expected number to be >=15`); any
 * other fault is a value of the wrong kind, and the answer says what the key takes. A key that holds a secret names the field and
 * never what was typed.
 */
function refusedValue(key: string, text: string, issues: readonly SchemaIssue[]): CliFailure {
  const secret = typedSecret(key);
  const range = issues.filter(isRangeIssue);
  if (range.length > 0) {
    const why = range.map((issue) => issue.message).join('; ');
    return invalidInput(`${key} ${secret ? 'is refused' : `cannot be ${text}`}: ${why}`, {
      key,
      issues: range.map((issue) => issue.message),
    });
  }
  const takes = inputTypeAt('settings.set', key.split('.'));
  if (takes === undefined) {
    return invalidSchema(`Invalid value for ${key}`, issues);
  }
  return invalidInput(
    `${key} takes ${takes}; ${secret ? 'what was typed' : `"${text}"`} is not one`,
    {
      key,
      takes,
    },
  );
}

/**
 * `onart settings set <key> <value>` (`settings.set`): the value is read as JSON, else taken as a string; it is in force when the
 * call answers. Answers `{ <key>: <value> }`; a secret reads `hidden`.
 */
export async function settingsSetCommand(
  ctx: StudioContext,
  key: string,
  text: string,
): Promise<CliOutcome> {
  if (!(SETTING_KEYS as readonly string[]).includes(key)) {
    const near = SETTING_KEYS.filter((name) => name.startsWith(`${key.split('.')[0] ?? ''}.`));
    return notFound(
      `No setting "${key}" to change; ${near.length > 0 ? `the keys: ${near.join(', ')}` : 'see `onart settings`'}`,
      { key },
    );
  }
  const parsed = SettingsSetInputSchema.safeParse(patchOf(key, settingValue(text)));
  if (!parsed.success) {
    return refusedValue(key, text, parsed.error.issues);
  }
  const input = parsed.data;
  const changed = await askChange(ctx, 'settings.set', SettingsSetResultSchema, (client, options) =>
    client.settings.set(input, options),
  );
  const value = SECRET_KEY.test(key) ? HIDDEN : (flatSettings(changed)[key] ?? null);
  return succeed({ [key]: value }, `${key} changed`);
}
