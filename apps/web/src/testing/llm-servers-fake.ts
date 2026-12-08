import { llmServerSerialOf } from '@onart/contracts';

import type { SettingsStudio } from './settings-studio.ts';
import type {
  LlmServer,
  LlmSettings,
  LlmSettingsPatch,
  LlmTestInput,
  LlmTestResult,
} from '@onart/contracts';

/** The settings of a fake whose assistant runs on one server, `llm-1`, at the section's address. */
export function withOneServer(base: SettingsStudio): void {
  const { llm } = base.settings;
  const server = {
    id: 'llm-1',
    address: llm.baseUrl,
    host: new URL(llm.baseUrl).host,
    keySet: llm.apiKeySet,
  };
  base.settings = { ...base.settings, llm: { ...llm, servers: [server], active: 'llm-1' } };
}

/**
 * A key written to the one server of a fake, or the one the last change took away put back (`held.keyBefore`): the section's key is that
 * server's.
 */
export function applyServerKey(
  held: { keyBefore: boolean },
  llm: LlmSettings,
  patch: LlmSettingsPatch,
): void {
  const key = patch.apiKey ?? patch.serverKey?.key;
  if (patch.restoreApiKey === true) {
    [llm.apiKeySet, held.keyBefore] = [held.keyBefore, llm.apiKeySet];
  } else if (key !== undefined) {
    held.keyBefore = llm.apiKeySet;
    llm.apiKeySet = key.trim() !== '';
  }
  if (llm.servers !== undefined) {
    llm.servers = llm.servers.map((one) => ({ ...one, keySet: llm.apiKeySet }));
  }
}

/** The servers after `llm.connect`, as the studio keeps them: a new address under the next id, an address already there unchanged. */
function connected(was: readonly LlmServer[], made: number, patch: LlmSettingsPatch): LlmServer[] {
  if (patch.connect === undefined) {
    return [...was];
  }
  const address = patch.connect.address.trim().replace(/\/+$/, '');
  if (was.some((one) => one.address === address)) {
    return [...was];
  }
  const keySet = (patch.connect.key ?? '') !== '';
  const id = `llm-${String(made + 1)}`;
  return [...was, { id, address, host: new URL(address).host, keySet }];
}

/** The assistant's servers after a change, as the studio keeps them: removed, connected under the next id, chosen. */
export function llmServersAfter(was: LlmSettings, patch: LlmSettingsPatch): LlmSettings {
  const made = Math.max(0, ...(was.servers ?? []).map((one) => llmServerSerialOf(one.id)));
  const kept = (was.servers ?? []).filter((one) => one.id !== patch.disconnect);
  const servers = connected(kept, made, patch);
  const chosen = servers.some((one) => one.id === patch.active) ? patch.active : undefined;
  const standing = servers.some((one) => one.id === was.active) ? was.active : undefined;
  const active = chosen ?? standing ?? servers[0]?.id;
  const inUse = servers.find((one) => one.id === active);
  return {
    ...was,
    servers,
    ...(active === undefined ? {} : { active }),
    ...(inUse === undefined ? {} : { baseUrl: inUse.address, apiKeySet: inUse.keySet }),
  };
}

/** What `settings.testLlm` answers of a server by the models the test gave it: none named, it does not answer. */
export function serverTest(models: readonly string[] | undefined): LlmTestResult {
  return models === undefined
    ? { ok: false, error: 'cannot be reached', reason: 'unreachable', knobs: [], priced: false }
    : { ok: true, models: [...models], knobs: [], priced: false };
}

/** The server a `settings.testLlm` asks: the one it names, else the one in use. */
export const testedServer = (input: LlmTestInput, llm: LlmSettings): string | undefined =>
  input?.server ?? llm.active;
