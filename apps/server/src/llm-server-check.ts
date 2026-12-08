/**
 * The check of a new assistant key: before `llm.connect` or a new `llm.serverKey` takes its place in the settings' queue, the studio asks the
 * server for its models (`GET {address}/models`) with the key typed, so a server that does not answer, or refuses the key, never joins the
 * list and never takes a key it refuses. The key goes to the server's address and nowhere else; it is in no answer, event, log line or error text.
 */
import { AppError } from '@onart/contracts';
import { makeOpenAiClient } from '@onart/infra';

import type { LlmFailureReason, LlmServerFile, LlmSettingsPatch } from '@onart/contracts';

/** The statuses a server answers a key it does not take with. */
const REFUSED_KEY_STATUSES: ReadonlySet<unknown> = new Set([401, 403]);

/** The patch's field a refusal names. */
type CheckedField = 'llm.connect' | 'llm.serverKey';

/** One server to ask: where, with which key, and the field of the patch that named it. */
interface Asked {
  readonly address: string;
  readonly key: string | undefined;
  readonly field: CheckedField;
}

/**
 * The servers a change asks for their models: the one it connects, and the connected one whose key it replaces (an empty key forgets the key
 * and is asked of no one; a server that is not connected is none to ask).
 */
const askedOf = (
  patch: Pick<LlmSettingsPatch, 'connect' | 'serverKey'>,
  servers: readonly Pick<LlmServerFile, 'id' | 'address'>[],
): Asked[] => {
  const { connect, serverKey } = patch;
  const keyed = servers.find((one) => one.id === serverKey?.id);
  return [
    ...(connect === undefined
      ? []
      : [{ address: connect.address, key: connect.key, field: 'llm.connect' as const }]),
    ...(serverKey === undefined || serverKey.key.trim() === '' || keyed === undefined
      ? []
      : [{ address: keyed.address, key: serverKey.key, field: 'llm.serverKey' as const }]),
  ];
};

/**
 * Asks the servers a change connects, or gives a new key, for their models; nothing when it does neither.
 * @throws {AppError} `INVALID_INPUT` (`details { key, reason: 'auth' }`) for a key the server refuses; else the client's own code
 * (`LLM_UNAVAILABLE`, or `LLM_BAD_OUTPUT` for an answer that is no list) with `details { key, reason }`, `timeout` or `unreachable`;
 * `key` is `llm.connect` or `llm.serverKey`, the field that carried the key.
 */
export const refuseUncheckedLlmServer = async (
  patch: Pick<LlmSettingsPatch, 'connect' | 'serverKey'> | undefined,
  llm: { readonly timeoutMs: number; readonly servers: readonly LlmServerFile[] },
): Promise<void> => {
  for (const { address, key, field } of patch === undefined ? [] : askedOf(patch, llm.servers)) {
    const client = makeOpenAiClient({
      settings: () =>
        Promise.resolve({
          baseUrl: address,
          ...(key === undefined || key.trim() === '' ? {} : { apiKey: key.trim() }),
          temperature: 0,
          external: true,
          timeoutMs: llm.timeoutMs,
        }),
    });
    try {
      await client.models();
    } catch (error) {
      throw refusalOf(error, field);
    }
  }
};

/**
 * Why an assistant server's answer failed, as the SPA words it: `auth` the key is refused, `timeout` it did not answer in time,
 * `unreachable` it cannot be reached or answered another failure, `other` what is no call's failure.
 */
export const llmFailureReason = (error: unknown): LlmFailureReason => {
  if (!(error instanceof AppError)) {
    return 'other';
  }
  if (REFUSED_KEY_STATUSES.has(error.details?.status)) {
    return 'auth';
  }
  return error.details?.kind === 'timeout' ? 'timeout' : 'unreachable';
};

/** The refusal a failed check stands for: the key refused, else the server that could not be asked, with the reason the SPA words. */
const refusalOf = (error: unknown, field: CheckedField): unknown => {
  if (!(error instanceof AppError)) {
    return error;
  }
  const reason = llmFailureReason(error);
  return reason === 'auth'
    ? new AppError('INVALID_INPUT', 'The server refused the key', {
        details: { key: field, reason },
      })
    : new AppError(error.code, error.message, {
        details: { key: field, reason },
        cause: error,
      });
};
