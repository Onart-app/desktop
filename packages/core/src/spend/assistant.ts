import { DOOR_REFUSAL, roundMoney, SPEND_CURRENCY } from '@onart/contracts';

import { conflictRefusal } from '../system/index.ts';

/** One call of the assistant on a priced external server, as the spend record takes it: the server's own cost of it. */
export interface AssistantCall {
  /** The server's name (its host). */
  readonly provider: string;
  /** The model the call asked. */
  readonly model: string;
  /** The server's address. */
  readonly endpoint: string;
  /** The server's id of the answer; a call whose answer names none gets one of the studio's. */
  readonly requestId: string;
  /** What the server said the call cost, in the spend currency. */
  readonly amount: number;
}

/**
 * What the assistant's calls on a priced external server are judged and recorded by: the user's monthly limit for them, this month's
 * sum of their cost, and the record they are written to (the one record of the cloud models, under the kind `assistant`).
 */
export interface AssistantSpend {
  /** The monthly limit of the assistant's calls in the spend currency, read at every call; undefined: none. */
  readonly limit: () => number | undefined;
  /** This calendar month's sum of the assistant's calls. */
  readonly spent: () => number;
  /** Appends one call to the spend record. */
  readonly record: (call: AssistantCall) => void;
}

/**
 * What a call tells once it is answered, as the record takes it: an answer that reports a cost is written as one entry; an answer that
 * reports none (a server that does not price its calls) records nothing.
 */
export const recordUsage =
  (spend: Pick<AssistantSpend, 'record'>, call: Omit<AssistantCall, 'requestId' | 'amount'>) =>
  ({
    cost,
    id,
  }: {
    readonly cost?: number | undefined;
    readonly id?: string | undefined;
  }): void => {
    if (cost !== undefined) {
      spend.record({ ...call, requestId: id ?? '', amount: cost });
    }
  };

/**
 * Refuses an assistant's call once this month's assistant spend has reached its limit, before anything is sent: a call's cost is known
 * only after it, so the call that crosses the limit runs and the next one is refused. With no limit nothing is judged.
 * @throws {AppError} `CONFLICT` with `details.reason` `spend-limit` (`price` 0, `left` 0, `currency`).
 */
export const refuseAssistantOverLimit = (
  spend: Pick<AssistantSpend, 'limit' | 'spent'>,
  subject: { readonly model: string; readonly provider: string },
): void => {
  const limit = spend.limit();
  if (limit === undefined || spend.spent() < limit) {
    return;
  }
  throw conflictRefusal(
    DOOR_REFUSAL.spendLimit,
    `The assistant's calls have reached this month's limit (${String(roundMoney(limit))} ${SPEND_CURRENCY})`,
    { ...subject, price: 0, left: 0, currency: SPEND_CURRENCY },
  );
};
