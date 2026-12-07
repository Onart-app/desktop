import { ORPCError, safe } from '@orpc/client';

/** What a refused call answers: the contract code, the message and the details the procedure attached. */
export interface Refusal {
  readonly code: string;
  readonly message: string;
  readonly data: Record<string, unknown>;
}

/**
 * The code, message and data of the contract error a call was refused with. A call that succeeds, or fails with anything
 * but a contract error, throws, so the test that expected a refusal fails there and not on a field it reads.
 * @throws {Error} `the call was not refused with a contract error` when it did not fail with one.
 */
export const refusalOf = async (call: Promise<unknown>): Promise<Refusal> => {
  const { error } = await safe(call);
  if (!(error instanceof ORPCError)) {
    throw new Error('the call was not refused with a contract error');
  }
  return {
    code: String(error.code),
    message: error.message,
    data: error.data as Record<string, unknown>,
  };
};

/**
 * What a call came to, as text with each pair's two values written alike: the answer, or the refusal's code, message and
 * details. Two outcomes are equal when nothing but the value of a pair tells them apart.
 * @throws {Error} Anything but a contract error the call failed with.
 */
export const outcomeOf = async (
  call: Promise<unknown>,
  pairs: readonly (readonly [string, string])[],
): Promise<string> => {
  const { data, error } = await safe(call);
  if (error !== null && !(error instanceof ORPCError)) {
    throw error;
  }
  const text = JSON.stringify(
    error === null
      ? { answer: data }
      : { code: String(error.code), message: error.message, data: error.data as unknown },
  );
  return pairs.reduce(
    (now, [value, twin], at) =>
      [value, twin].reduce(
        (one, name) => one.replaceAll(JSON.stringify(name).slice(1, -1), `<${String(at)}>`),
        now,
      ),
    text,
  );
};
