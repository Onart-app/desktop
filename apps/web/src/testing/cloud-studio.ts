import { activeProviderOf, DEFAULT_CLOUD_SETTINGS } from '@onart/contracts';

import { llmServersAfter, serverTest, testedServer } from './llm-servers-fake.ts';
import { fakeSettingsStudio, shareSettings } from './settings-studio.ts';

import type {
  CloudSettings,
  CloudSettingsPatch,
  LlmSettingsPatch,
  LlmTestInput,
} from '@onart/contracts';
import type { StudioClient } from '../shared/api/index.ts';
import type { SettingsStudio } from './settings-studio.ts';

/** A studio that also answers `settings.set` for `cloud` and the assistant's servers, for tests of the servers page «Хмарні моделі». */
export interface CloudStudio extends SettingsStudio {
  /** The `cloud` patch of every `settings.set` that names it, in order. */
  cloudSets: CloudSettingsPatch[];
  /** The `llm` patch of every `settings.set` that names it, in order. */
  llmSets: LlmSettingsPatch[];
  /** The next `settings.set` of a key, or of a connection, is refused as the key's host refuses a wrong key (once). */
  refuseNextKey: () => void;
  /** The next `llm.connect` is refused as a server that does not answer (once). */
  downNext: () => void;
  /** What `settings.testLlm` of each server lists, by its id; a server not named lists none. */
  serverModels: Record<string, string[]>;
  /** Sends the `settings.changed` event for the settings now stored. */
  emitChanged: () => void;
}

/**
 * The `cloud` section after a change, as the studio answers it: a key stored or forgotten connects or ends its provider.
 */
const cloudAfter = (shown: CloudSettings | undefined, patch: CloudSettingsPatch): CloudSettings => {
  const was = shown ?? DEFAULT_CLOUD_SETTINGS;
  // `null` takes the limit away; a patch that does not name it keeps it
  const limit = patch.limit === undefined ? was.limit : (patch.limit ?? undefined);
  const providers = was.providers.map((row) => {
    const key = patch.keys?.[row.id];
    return { id: row.id, keySet: key === undefined ? row.keySet : key !== '' };
  });
  const connections = connectionsAfter(was.connections, patch);
  const connected = new Set<string>([
    ...providers.filter((row) => row.keySet).map((row) => row.id),
    ...connections.map((one) => one.type),
  ]);
  // as the studio keeps it: the pick, else the type whose first key was just stored, else the one that stood
  const fresh = providers.find(
    (row) => row.keySet && was.providers.find((one) => one.id === row.id)?.keySet !== true,
  )?.id;
  const stored = [patch.active, fresh, was.active].find(
    (id) => id !== undefined && connected.has(id),
  );
  const active = activeProviderOf(stored, connected);
  return {
    agentsMaySpend: patch.agentsMaySpend ?? was.agentsMaySpend,
    spent: was.spent,
    ...(limit === undefined ? {} : { limit, left: Math.max(0, limit - was.spent) }),
    ...(active === undefined ? {} : { active }),
    providers,
    connections,
  };
};

/** The connections after a change, as the studio keeps them: a new one takes the next number, models are replaced, a removed one goes. */
const connectionsAfter = (
  was: CloudSettings['connections'],
  patch: CloudSettingsPatch,
): CloudSettings['connections'] => {
  const kept = was
    .filter((one) => one.id !== patch.disconnect)
    .map((one) =>
      patch.connectionModels?.id === one.id
        ? { ...one, models: patch.connectionModels.models }
        : one,
    );
  if (patch.connect === undefined) {
    return kept;
  }
  const made = Math.max(0, ...was.map((one) => Number(one.id.split('-').at(-1)))) + 1;
  const { type, address, models } = patch.connect;
  return [
    ...kept,
    {
      id: `${type}-${String(made)}`,
      type,
      host: new URL(address).host,
      address,
      models: models ?? [],
    },
  ];
};

/**
 * `settings.set` of `llm` (the assistant's servers: a connect refused as a server that does not answer while `down()` says so) and
 * `settings.testLlm` (a server lists the models `serverModels` gives it) over the fake's settings.
 */
function llmProcedures(studio: CloudStudio, down: () => boolean) {
  return {
    setLlm: (llm: LlmSettingsPatch) => {
      studio.llmSets.push(structuredClone(llm));
      if (llm.connect !== undefined && down()) {
        const data = { key: 'llm.connect', reason: 'unreachable' };
        const error = Object.assign(new Error('unreachable'), { code: 'LLM_UNAVAILABLE', data });
        return Promise.reject(error);
      }
      studio.settings = { ...studio.settings, llm: llmServersAfter(studio.settings.llm, llm) };
      studio.emitChanged();
      return Promise.resolve(structuredClone(studio.settings));
    },
    testLlm: (input: LlmTestInput) => {
      const server = testedServer(input, studio.settings.llm);
      const models = server === undefined ? undefined : studio.serverModels[server];
      return Promise.resolve(serverTest(models));
    },
  };
}

/** `fakeSettingsStudio` plus `settings.set` for `cloud`: it applies the patch to the stored settings and sends `settings.changed` like the studio. */
export function fakeCloudStudio(): CloudStudio {
  const base = fakeSettingsStudio();
  const feed = base.gallery.studio;
  let refuse = false;
  let down = false;
  let eventId = 1800;
  const studio: CloudStudio = {
    ...base,
    cloudSets: [],
    llmSets: [],
    serverModels: {},
    refuseNextKey: () => {
      refuse = true;
    },
    downNext: () => {
      down = true;
    },
    emitChanged: () => {
      eventId += 1;
      feed.emit({
        id: eventId,
        type: 'settings.changed',
        at: '2026-11-29T10:00:00.000Z',
        data: structuredClone(studio.settings),
      });
    },
  };
  shareSettings(studio, base);
  studio.settings = { ...studio.settings, cloud: structuredClone(DEFAULT_CLOUD_SETTINGS) };
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  const { setLlm, testLlm } = llmProcedures(studio, () => {
    const was = down;
    down = false;
    return was;
  });
  const set = ({ cloud, llm }: { cloud?: CloudSettingsPatch; llm?: LlmSettingsPatch }) => {
    if (llm !== undefined) {
      return setLlm(llm);
    }
    if (cloud === undefined) {
      return Promise.resolve(structuredClone(studio.settings));
    }
    studio.cloudSets.push(structuredClone(cloud));
    if (refuse && cloud.connect !== undefined) {
      refuse = false;
      return Promise.reject(
        Object.assign(new Error('refused'), { code: 'PROVIDER_FAILED', data: { reason: 'auth' } }),
      );
    }
    if (refuse && cloud.keys !== undefined) {
      refuse = false;
      return Promise.reject(
        Object.assign(new Error('refused'), { code: 'INVALID_INPUT', data: { reason: 'refused' } }),
      );
    }
    studio.settings = { ...studio.settings, cloud: cloudAfter(studio.settings.cloud, cloud) };
    studio.emitChanged();
    return Promise.resolve(structuredClone(studio.settings));
  };
  // the service of a connection lists 42 models, whatever the address
  const check = () =>
    Promise.resolve({
      listed: true,
      models: Array.from({ length: 42 }, (_, index) => `model-${String(index + 1)}`),
    });
  feed.client = {
    ...client,
    settings: { ...client.settings, set, testLlm },
    cloud: { ...client.cloud, check },
  } as unknown as StudioClient;
  return studio;
}
