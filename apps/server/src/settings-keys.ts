import { SETTING_KEYS } from '@onart/contracts';

import type { SettingKey } from '@onart/contracts';

const isSettingKey = (key: string): key is SettingKey =>
  (SETTING_KEYS as readonly string[]).includes(key);

/** The sub-sections whose keys are named one by one: `llm.local` is `llm.local.active`, `llm.local.models` and `llm.local.quants`, `agent.mcp` is `enabled` and `port`, `agent.maintenance` its switch and message, `memory.autoLoad` its three switches, `memory.groupWhere` its three places. */
const NESTED_SECTIONS: ReadonlySet<string> = new Set([
  'llm.local',
  'agent.mcp',
  'agent.maintenance',
  'memory.autoLoad',
  'memory.groupWhere',
  'cloud.keys',
]);

/** The dotted keys of one section's patch. */
const sectionKeys = (section: string, given: object | undefined): string[] =>
  Object.entries(given ?? {})
    .filter(([, value]) => value !== undefined)
    .flatMap(([key, value]) =>
      NESTED_SECTIONS.has(`${section}.${key}`)
        ? sectionKeys(`${section}.${key}`, value as object)
        : [`${section}.${key}`],
    );

/** The dotted keys a change names (`section.key`); a key that is no setting is dropped. */
export const keysNamed = (patch: object): SettingKey[] =>
  Object.entries(patch)
    .flatMap(([section, given]) => sectionKeys(section, given as object | undefined))
    .filter(isSettingKey);
