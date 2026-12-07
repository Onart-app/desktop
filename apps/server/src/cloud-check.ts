/**
 * The check of a cloud connection: the studio asks a service on a protocol for its models (`GET {address}/models`) with the person's key
 * before anything is stored, so a key the service refuses or a service that cannot be reached never becomes a connection. The key is sent to
 * the address the person typed (or the stored connection's) and nowhere else; it is in no answer, event, log line or error text.
 */
import { AppError, isRemoteServiceId } from '@onart/contracts';
import { makeOpenAiImagesClient, systemSleep } from '@onart/infra';

import { connectionOf } from './settings-cloud.ts';

import type {
  CloudCheck,
  CloudCheckInput,
  CloudSettingsPatch,
  RemoteServiceId,
} from '@onart/contracts';
import type { CloudView } from './settings-cloud.ts';

/** Who is asked: the provider's name in a failure, the address as typed (or stored) and the key to send. */
interface Asked {
  readonly provider: string;
  readonly address: string;
  readonly key: string;
}

/** The service a check is asked of: a typed connection as it stands, a stored one by its id with its stored key. */
const askedOf = (view: CloudView, input: CloudCheckInput): Asked => {
  if (!('id' in input)) {
    return { provider: input.type, address: input.address, key: input.key };
  }
  const stored = connectionOf(view, input.id);
  if (stored === undefined) {
    throw new AppError('NOT_FOUND', 'There is no such connection', {
      details: { key: 'cloud.id', reason: 'unknown' },
    });
  }
  return { provider: stored.id, address: stored.address, key: stored.key };
};

/** Asks the service of a typed connection, or of a stored one by its id, for its models; the check itself ends at the client's own time. */
export const checkConnection = (
  view: CloudView,
  input: CloudCheckInput,
  signal: AbortSignal,
): Promise<CloudCheck> => {
  const { provider, address, key } = askedOf(view, input);
  return makeOpenAiImagesClient({
    provider,
    baseUrl: address.replace(/\/+$/, ''),
    key: () => key,
    fetch,
    sleep: systemSleep,
  }).models(signal);
};

/**
 * What asks a named service whether it takes a key (the service's own call, by its wire): it resolves for a key the service accepts, and
 * for a service that has no such call; a key it refuses is `PROVIDER_FAILED` with the reason `auth`.
 */
export type ServiceKeyCheck = (
  id: RemoteServiceId,
  key: string,
  signal: AbortSignal,
) => Promise<void>;

/**
 * The check a `settings.set` that stores a named service's key makes before the change takes its place in the queue: the service is asked
 * about each new key the patch names (a forgotten one needs none), and a key it refuses is not stored.
 * @throws {AppError} `INVALID_INPUT` (`details { key: 'cloud.keys.<id>', reason: 'refused' }`) for a key the service refuses, the check's
 * own `PROVIDER_FAILED` when it could not be asked. The key's text is in neither.
 */
export const refuseUncheckedServiceKeys = async (
  patch: CloudSettingsPatch | undefined,
  check: ServiceKeyCheck | undefined,
): Promise<void> => {
  const untilAnswered = new AbortController().signal; // the client's own time ends the check
  for (const [id, key] of Object.entries(patch?.keys ?? {})) {
    if (check === undefined || key === '' || !isRemoteServiceId(id)) {
      continue;
    }
    try {
      await check(id, key, untilAnswered);
    } catch (error) {
      if (error instanceof AppError && error.details?.reason === 'auth') {
        throw new AppError('INVALID_INPUT', 'The service refused the key', {
          details: { key: `cloud.keys.${id}`, reason: 'refused' },
        });
      }
      throw error;
    }
  }
};

/**
 * The check a `settings.set` that connects makes before the change takes its place in the queue: `connect` asks the new service, and
 * `connectionKey` asks the stored connection's service with the new key. A refused key or an unreachable service throws the check's
 * `PROVIDER_FAILED` and nothing is stored; a service that lists, or has no list (404), passes.
 * @throws {AppError} `PROVIDER_FAILED` with the reason `auth`, `unreachable` or `timeout`.
 */
export const refuseUncheckedConnections = async (
  patch: CloudSettingsPatch | undefined,
  view: () => CloudView,
): Promise<void> => {
  const untilAnswered = new AbortController().signal; // the client's own time ends the check
  if (patch?.connect !== undefined) {
    const { type, address, key } = patch.connect;
    await checkConnection(view(), { type, address, key }, untilAnswered);
  }
  const stored =
    patch?.connectionKey === undefined ? undefined : connectionOf(view(), patch.connectionKey.id);
  if (patch?.connectionKey !== undefined && stored !== undefined) {
    const { type, address } = stored;
    await checkConnection(view(), { type, address, key: patch.connectionKey.key }, untilAnswered);
  }
};
