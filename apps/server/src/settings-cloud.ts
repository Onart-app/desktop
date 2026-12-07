/**
 * The `cloud` section of `config.json`: the key of each named service that runs models on its own servers (one per service, at its id), the
 * connections of the general protocols (an address, a key and the models picked from the service, under ids that are never used twice),
 * the user's switch that lets an agent start a paid call and the monthly spending limit. A key is stored in plain text like the LLM's API key
 * (a local studio) and never leaves the server: `settings.get` says only whether a service's key is stored and shows a connection without it,
 * and the provider's engine reads the text through {@link remoteKeyOf} at every call. A provider is connected while its key is stored (a
 * protocol while a connection of it stands), and only then are its models listed and called; forgetting the key or removing the connection
 * ends it. Pure: the settings store (`settings.ts`) calls it under its one write path.
 */
import {
  activeProviderOf,
  connectionHostOf,
  connectionIdOf,
  isRecord,
  isRemoteServiceId,
  REMOTE_PROVIDER_IDS,
  REMOTE_SERVICE_IDS,
  roundMoney,
} from '@onart/contracts';

import type {
  CloudFile,
  CloudSettings,
  CloudSettingsPatch,
  ConnectionFile,
  RemoteServiceId,
} from '@onart/contracts';

/** What the section reads from a config: its raw `cloud` section. */
export interface CloudView {
  cloud?: CloudFile | undefined;
}

/** The connections of the protocols now stored, in the order they were made. */
export const connectionsOf = (view: CloudView): readonly ConnectionFile[] =>
  view.cloud?.connections ?? [];

/** The stored connection with this id, or `undefined` once it is removed (or never was). */
export const connectionOf = (view: CloudView, id: string): ConnectionFile | undefined =>
  connectionsOf(view).find((one) => one.id === id);

/**
 * The stored text of a provider's key (a service's, or a connection's by its id), or `undefined` when none is stored: the provider is
 * connected exactly while one is.
 */
export const remoteKeyOf = (view: CloudView, provider: string): string | undefined =>
  isRemoteServiceId(provider) ? view.cloud?.[provider] : connectionOf(view, provider)?.key;

/** Whether an agent may start a paid call: only after the user set the switch. */
export const agentsMaySpendOf = (view: CloudView): boolean => view.cloud?.agentsMaySpend === true;

/** The monthly spending limit the user set, or `undefined` for none: read at every judgement, so a change is live. */
export const spendLimitOf = (view: CloudView): number | undefined => view.cloud?.limit;

/**
 * The `cloud` section in force (`settings.get`): a row per service with whether its key is stored, never the text, the connections (their
 * address and models, never their key), the switch, the monthly limit, what this month has spent and what is left under the limit (none
 * without one).
 */
export const cloudSettingsOf = (view: CloudView, spent: number): CloudSettings => {
  const limit = spendLimitOf(view);
  const providers = REMOTE_SERVICE_IDS.map((id) => ({
    id,
    keySet: remoteKeyOf(view, id) !== undefined,
  }));
  const connections = connectionsOf(view).map(({ id, type, address, models }) => ({
    id,
    type,
    host: connectionHostOf(address),
    address,
    models: [...models],
  }));
  const active = activeProviderOf(
    view.cloud?.active,
    new Set<string>([
      ...providers.filter((one) => one.keySet).map((one) => one.id),
      ...connections.map((one) => one.type),
    ]),
  );
  return {
    providers,
    connections,
    ...(active === undefined ? {} : { active }),
    agentsMaySpend: agentsMaySpendOf(view),
    ...(limit === undefined ? {} : { limit, left: Math.max(0, roundMoney(limit - spent)) }),
    spent,
  };
};

/** A service's key after a change: the typed text, else the stored one; none when forgotten or never stored. */
const keyAfter = (
  kept: Record<string, unknown>,
  patch: CloudSettingsPatch,
  id: RemoteServiceId,
): string | undefined => {
  const text = patch.keys?.[id] ?? kept[id];
  return typeof text === 'string' && text !== '' ? text : undefined;
};

/** The number a connection's id ends in (`openai-compatible-3` is 3): 0 for an id with none. */
const numberOf = (id: string): number => Number(/-(\d+)$/.exec(id)?.[1] ?? 0);

/** What the connections are after a change, and the counter their ids are made from. */
interface ConnectionsAfter {
  readonly list: readonly ConnectionFile[];
  readonly made: number;
}

/**
 * The connections after a change: one named by `disconnect` goes with its key, `connectionModels` and `connectionKey` replace the models and
 * the key of the one they name, and `connect` adds one under the next id of the counter. The counter never falls (the highest id ever made, or
 * the stored count), so an id is never used twice, also after a removal.
 */
const connectionsAfter = (
  stored: readonly ConnectionFile[],
  made: number,
  patch: CloudSettingsPatch,
): ConnectionsAfter => {
  const before = Math.max(made, ...stored.map((one) => numberOf(one.id)));
  const list = stored
    .filter((one) => one.id !== patch.disconnect)
    .map((one) => ({
      ...one,
      ...(patch.connectionModels?.id === one.id
        ? { models: [...new Set(patch.connectionModels.models)] }
        : {}),
      ...(patch.connectionKey?.id === one.id ? { key: patch.connectionKey.key } : {}),
    }));
  if (patch.connect === undefined) {
    return { list, made: before };
  }
  const { type, address, key, models } = patch.connect;
  const next = before + 1;
  const added = {
    id: connectionIdOf(type, next),
    type,
    address,
    key,
    models: [...new Set(models ?? [])],
  };
  return { list: [...list, added], made: next };
};

/**
 * The stored choice of the connection type after a change: the patch's own pick, else the type whose first key (or first connection) the
 * patch stores, else the one stored; only a type connected after the change counts, so choosing another type never touches a key and a
 * forgotten key takes its choice with it.
 */
const activeAfter = (
  kept: Record<string, unknown>,
  patch: CloudSettingsPatch,
  connected: ReadonlySet<string>,
  fresh: readonly string[],
): string | undefined => {
  const wanted = [patch.active, ...fresh, kept.active].find(
    (pick) => typeof pick === 'string' && connected.has(pick),
  );
  return REMOTE_PROVIDER_IDS.find((id) => id === wanted);
};

/** The types connected after a change: the services whose key is stored and the protocols with a connection. */
const connectedAfter = (
  keys: readonly { id: RemoteServiceId; key: string | undefined }[],
  list: readonly ConnectionFile[],
): ReadonlySet<string> =>
  new Set<string>([
    ...keys.flatMap((one) => (one.key === undefined ? [] : [one.id])),
    ...list.map((one) => one.type),
  ]);

/** The types a change connects for the first time: a service whose first key it stores, a protocol whose first connection it makes. */
const freshTypes = (
  kept: Record<string, unknown>,
  keys: readonly { id: RemoteServiceId; key: string | undefined }[],
  patch: CloudSettingsPatch,
): readonly string[] => {
  const made = ((kept as CloudFile).connections ?? []).map((one) => one.type as string);
  const type = patch.connect?.type;
  return [
    ...keys.flatMap((one) =>
      one.key !== undefined && typeof kept[one.id] !== 'string' ? [one.id] : [],
    ),
    ...(type !== undefined && !made.includes(type) ? [type] : []),
  ];
};

/**
 * The `cloud` section of `config.json` after a change: a key the patch does not name stays, a named key takes its text and an empty one is
 * forgotten; the connections change as {@link connectionsAfter} says and no change touches another's key or connection; the connection type
 * chosen (`active`) is stored while it is connected; the agents' switch is stored only while it is on (off is the default); `undefined` when
 * nothing is left, so the section goes. Whatever else the stored section held (the list of switched-off providers of an older file) is
 * dropped. The result is validated by the config's own schema afterwards.
 */
export const cloudFile = (
  stored: unknown,
  patch: CloudSettingsPatch,
): Record<string, unknown> | undefined => {
  const kept = isRecord(stored) ? stored : {};
  const before = (kept as CloudFile).connections ?? [];
  const keys = REMOTE_SERVICE_IDS.map((id) => ({ id, key: keyAfter(kept, patch, id) }));
  const { list, made } = connectionsAfter(before, (kept as CloudFile).connectionsMade ?? 0, patch);
  const spend = patch.agentsMaySpend ?? kept.agentsMaySpend;
  // `null` takes the limit away; a patch that does not name it keeps the one stored
  const limit = patch.limit === undefined ? kept.limit : patch.limit;
  const active = activeAfter(
    kept,
    patch,
    connectedAfter(keys, list),
    freshTypes(kept, keys, patch),
  );
  const next = {
    ...Object.fromEntries(
      keys.flatMap((one) => (one.key === undefined ? [] : [[one.id, one.key]])),
    ),
    ...(list.length === 0 ? {} : { connections: list }),
    ...(made === 0 ? {} : { connectionsMade: made }),
    ...(active === undefined ? {} : { active }),
    ...(spend === true ? { agentsMaySpend: true } : {}),
    ...(typeof limit === 'number' ? { limit } : {}),
  };
  return Object.keys(next).length === 0 ? undefined : next;
};
