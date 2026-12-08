/**
 * The assistant's servers in `config.json`'s `llm` section: a list of OpenAI-protocol servers (`servers`, each its fixed address, its key
 * itself, the model the panel's menu picked on it and its sampling), `active`, the one the assistant runs on, and `serversMade`, the counter
 * their ids come from (it only grows, so an id is never used twice). A file from before the list holds one server as `baseUrl`, `apiKey`,
 * `model` and `sampling`: it is read as the list's first server, in use, and the first change of the section writes it so; nothing of its
 * address or key is lost. Pure: the config reads it and the settings store calls it under its one write path.
 */
import {
  AppError,
  DEFAULT_LLM_BASE_URL,
  isRecord,
  llmServerIdOf,
  llmServerSerialOf,
} from '@onart/contracts';

import type { LlmConfig } from './config.ts';
import type { LlmSampling, LlmServerFile, LlmSettingsPatchSchema } from '@onart/contracts';
import type { z } from 'zod';

/** The keys of the one server a file from before the list holds. */
const LEGACY_KEYS = ['baseUrl', 'apiKey', 'model', 'sampling'] as const;

/** What a file's `llm` section may hold of the servers, old keys and new. */
interface ServersPart {
  readonly baseUrl?: string | undefined;
  readonly apiKey?: string | undefined;
  readonly model?: string | undefined;
  readonly sampling?: LlmSampling | undefined;
  readonly servers?: readonly LlmServerFile[] | undefined;
  readonly active?: string | undefined;
  readonly serversMade?: number | undefined;
}

/** Whether a section names the one server of a file from before the list. */
const namesLegacyServer = (part: ServersPart): boolean =>
  LEGACY_KEYS.some((key) => part[key] !== undefined);

/** The one server of a file from before the list, as the list's first: its address (the default one when unnamed), key, model and sampling. */
const legacyServerOf = (part: ServersPart): LlmServerFile => ({
  id: llmServerIdOf(1),
  address: part.baseUrl ?? DEFAULT_LLM_BASE_URL,
  ...(part.apiKey === undefined ? {} : { key: part.apiKey }),
  ...(part.model === undefined ? {} : { model: part.model }),
  ...(part.sampling === undefined ? {} : { sampling: part.sampling }),
});

/** The assistant's servers a section holds: its list, else the one server of a file from before the list, else none. */
export const serversOf = (part: ServersPart): readonly LlmServerFile[] =>
  part.servers ?? (namesLegacyServer(part) ? [legacyServerOf(part)] : []);

/** The server the assistant runs on: the one `active` names while it is connected, else the first; none while none is connected. */
export const inUseServerOf = (
  servers: readonly LlmServerFile[],
  active: string | undefined,
): LlmServerFile | undefined => servers.find((one) => one.id === active) ?? servers[0];

/** The counter after `servers`: never below the stored one or any id's number. */
export const serversMadeOf = (
  servers: readonly LlmServerFile[],
  made: number | undefined,
): number => Math.max(made ?? 0, ...servers.map((one) => llmServerSerialOf(one.id)));

/** A validated change of the LLM section. */
type LlmPatch = z.output<typeof LlmSettingsPatchSchema>;

/** The list while a change is applied: the servers, the id in use and the counter. */
interface Servers {
  readonly list: LlmServerFile[];
  readonly active: string | undefined;
  readonly made: number;
}

/** `servers` with a new server at `address` (and its key), under the next id of the counter; it is in use when it is the only one. */
const added = (servers: Servers, address: string, key: string | undefined): Servers => {
  const made = servers.made + 1;
  const server: LlmServerFile = {
    id: llmServerIdOf(made),
    address,
    ...(key === undefined || key === '' ? {} : { key }),
  };
  return {
    list: [...servers.list, server],
    active: servers.list.length === 0 ? server.id : servers.active,
    made,
  };
};

/** `servers` with the server `id` changed by `change`. */
const changed = (
  servers: Servers,
  id: string | undefined,
  change: (one: LlmServerFile) => LlmServerFile,
): Servers => ({
  ...servers,
  list: servers.list.map((one) => (one.id === id ? change(one) : one)),
});

/** The entries of `record` but those of `keys`. */
export const withoutKeys = <T extends object, K extends string>(
  record: T,
  keys: readonly K[],
): Omit<T, K> =>
  Object.fromEntries(
    Object.entries(record).filter(([key]) => !(keys as readonly string[]).includes(key)),
  ) as Omit<T, K>;

/** A server with its key or its model set, or forgotten by an empty text. */
const withText = (one: LlmServerFile, name: 'key' | 'model', text: string): LlmServerFile => {
  const next = { ...one };
  if (text === '') {
    Reflect.deleteProperty(next, name);
  } else {
    next[name] = text;
  }
  return next;
};
const withKey = (one: LlmServerFile, key: string): LlmServerFile => withText(one, 'key', key);

/** A server with its sampling set, or forgotten when no value is left. */
const withSampling = (one: LlmServerFile, sampling: LlmSampling): LlmServerFile => {
  const next = { ...one };
  if (Object.keys(sampling).length === 0) {
    Reflect.deleteProperty(next, 'sampling');
  } else {
    next.sampling = sampling;
  }
  return next;
};

/** A server connected at `address` (a server's address is fixed: the same address is the same server), else a new one. */
const connected = (servers: Servers, address: string, key: string | undefined): Servers => {
  const known = servers.list.find((one) => one.address === address);
  if (known === undefined) {
    return added(servers, address, key);
  }
  return key === undefined || key === ''
    ? servers
    : changed(servers, known.id, (one) => withKey(one, key));
};

/** `baseUrl`: the assistant on the server at that address, connected unasked when none is. */
const movedTo = (servers: Servers, address: string): Servers => {
  const after = connected(servers, address, undefined);
  return { ...after, active: after.list.find((one) => one.address === address)?.id };
};

/** The server the in-use keys of a change act on: the one in use, else a first one at the default address made for them. */
const withInUse = (servers: Servers): Servers =>
  servers.list.length === 0 ? added(servers, DEFAULT_LLM_BASE_URL, undefined) : servers;

/** The in-use server's own keys of a change (`apiKey`, `model`, `sampling`) on it. */
const inUseKeys = (servers: Servers, patch: LlmPatch): Servers => {
  if (patch.apiKey === undefined && patch.model === undefined && patch.sampling === undefined) {
    return servers;
  }
  const ready = withInUse(servers);
  const id = inUseServerOf(ready.list, ready.active)?.id;
  return changed(ready, id, (one) => {
    const keyed = patch.apiKey === undefined ? one : withKey(one, patch.apiKey);
    const modelled = patch.model === undefined ? keyed : withText(keyed, 'model', patch.model);
    return patch.sampling === undefined ? modelled : withSampling(modelled, patch.sampling);
  });
};

/** The values of one server a change names by its id (its key, its sampling), on that server whichever is in use; a server that is gone changes nothing. */
const serverValues = (servers: Servers, patch: LlmPatch): Servers => {
  const { serverKey, serverSampling } = patch;
  const keyed =
    serverKey === undefined
      ? servers
      : changed(servers, serverKey.id, (one) => withKey(one, serverKey.key));
  return serverSampling === undefined
    ? keyed
    : changed(keyed, serverSampling.id, (one) => withSampling(one, serverSampling.sampling));
};

/** The servers after a change: removed, connected, moved to, chosen, the values of one changed by its id, and the in-use server's own keys, in that order. */
const serversAfter = (before: Servers, patch: LlmPatch): Servers => {
  const kept: Servers =
    patch.disconnect === undefined
      ? before
      : {
          ...before,
          list: before.list.filter((one) => one.id !== patch.disconnect),
          active: before.active === patch.disconnect ? undefined : before.active,
        };
  const linked =
    patch.connect === undefined ? kept : connected(kept, patch.connect.address, patch.connect.key);
  const moved = patch.baseUrl === undefined ? linked : movedTo(linked, patch.baseUrl);
  const chosen =
    patch.active !== undefined && moved.list.some((one) => one.id === patch.active)
      ? { ...moved, active: patch.active }
      : moved;
  return inUseKeys(serverValues(chosen, patch), patch);
};

/** The parts of a patch that change the servers (`restoreApiKey` stands for a `serverKey` by then): no other key of the section names them. */
export const SERVER_KEYS = [
  'baseUrl',
  'apiKey',
  'model',
  'sampling',
  'connect',
  'serverKey',
  'serverSampling',
  'disconnect',
  'active',
  'restoreApiKey',
] as const;

/** The keys a file's `llm` section holds of the servers: the list's own and those of the one server of a file from before it. */
export const LLM_SERVER_FILE_KEYS = [...LEGACY_KEYS, 'servers', 'active', 'serversMade'] as const;

/**
 * The `llm` section after a change of the servers: the one server of a file from before the list is written as the list's first (in
 * use), and the change's server keys act on the list. The other keys of the section are left to the caller; `undefined` keys of the result
 * are absent.
 */
export const llmServersFile = (stored: unknown, patch: LlmPatch): Record<string, unknown> => {
  const kept = isRecord(stored) ? stored : {};
  const part = kept as ServersPart;
  const list = [...serversOf(part)];
  const before: Servers = {
    list,
    active: inUseServerOf(list, part.active)?.id,
    made: serversMadeOf(list, part.serversMade),
  };
  const after = SERVER_KEYS.some((key) => patch[key] !== undefined)
    ? serversAfter(before, patch)
    : before;
  // the one server of a file from before the list is written as the list's first, whatever the change
  return {
    ...withoutKeys(kept, LLM_SERVER_FILE_KEYS),
    ...(after.list.length === 0 ? {} : { servers: after.list }),
    ...(after.active === undefined || after.list.length === 0 ? {} : { active: after.active }),
    ...(after.made === 0 ? {} : { serversMade: after.made }),
  };
};

/**
 * Stored sections, or a settings file's, with the `llm` section's one server of a file from before the list read as the list's first, so the
 * transfer's rule for the servers (they go only with the keys, and a list a file carries replaces this PC's) acts on the list and not on the
 * old keys: a file without keys neither moves his server's key to another address nor leaves it on the default one. `keysCarried` false
 * leaves the sections as they are (a file from before the list that carries no keys holds no server to take).
 */
export const withServersListed = (
  sections: Readonly<Record<string, unknown>>,
  keysCarried: boolean,
): Readonly<Record<string, unknown>> =>
  keysCarried && isRecord(sections.llm)
    ? { ...sections, llm: llmServersFile(sections.llm, {}) }
    : sections;

/**
 * The key the last change of a server's key took away, with the server it was on: its id and its address, which never changes, so a
 * list that came in later under the same id (a settings import) is told from the server the key belonged to (`key` absent: the server had none).
 */
export interface TakenKey {
  readonly id: string;
  readonly address: string;
  readonly key: string | undefined;
}

/**
 * `restoreApiKey` becomes the `serverKey` write it stands for: the key the last change took away, on its server (`previousKey`, kept in
 * memory only). The server is told by its id and its address among `servers`: one that is gone, or whose id now names another address,
 * takes nothing.
 * @throws AppError `INVALID_INPUT` when there is none to put back, or the call also gives an `apiKey` or a `serverKey`
 */
export const restoredPatch = <P extends { llm?: LlmPatch | undefined }>(
  patch: P,
  previousKey: TakenKey | undefined,
  servers: readonly LlmServerFile[],
): P => {
  if (patch.llm?.restoreApiKey !== true) {
    return patch;
  }
  const stands = servers.some(
    (one) => one.id === previousKey?.id && one.address === previousKey.address,
  );
  if (
    patch.llm.apiKey !== undefined ||
    patch.llm.serverKey !== undefined ||
    previousKey?.key === undefined ||
    !stands
  ) {
    throw new AppError('INVALID_INPUT', 'There is no earlier API key to restore.');
  }
  const serverKey = { id: previousKey.id, key: previousKey.key };
  return { ...patch, llm: { ...patch.llm, restoreApiKey: undefined, serverKey } };
};

/** What the assistant runs with on `server`: its address (the default one with none connected), key, model and sampling. */
export const serverFacts = (server: LlmServerFile | undefined) => ({
  baseUrl: server?.address ?? DEFAULT_LLM_BASE_URL,
  ...(server?.key === undefined ? {} : { apiKey: server.key }),
  ...(server?.model === undefined ? {} : { model: server.model }),
  ...(server?.sampling === undefined ? {} : { sampling: server.sampling }),
});

/** The section as the connected server `id` would run it: its address, key, model and sampling in place of the server in use's. */
export const llmOnServer = (llm: LlmConfig, id: string | undefined): LlmConfig => {
  const server = llm.servers.find((one) => one.id === id);
  return server === undefined
    ? llm
    : { ...withoutKeys(llm, ['apiKey', 'model', 'sampling']), ...serverFacts(server) };
};

/**
 * The key a change of a server's key took away, with the server it was on: what «restoreApiKey» puts back. Undefined when no server that
 * stays changed its key.
 */
export const keyTakenOf = (
  before: readonly LlmServerFile[],
  after: readonly LlmServerFile[],
): TakenKey | undefined => {
  const moved = after.find((one) => {
    const was = before.find((old) => old.id === one.id);
    return was !== undefined && was.key !== one.key;
  });
  return moved === undefined
    ? undefined
    : {
        id: moved.id,
        address: moved.address,
        key: before.find((old) => old.id === moved.id)?.key,
      };
};
