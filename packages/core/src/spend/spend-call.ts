import {
  drawnFrame,
  priceFor,
  priceUnits,
  quotesEachCall,
  SPEND_CURRENCY,
  unitPriceAt,
} from '@onart/contracts';

import { estimateOf, refuseOverLimit, roomUnder } from './spend.ts';

import type { EngineProgress } from '../engines/index.ts';
import type { JobRecord } from '../queue/index.ts';
import type { Clock } from '../system/index.ts';
import type { RunSpend } from './spend.ts';
import type { FrameId, JobId, ModelAdapter, SpendEntry } from '@onart/contracts';

/** One paid call of a running job: what its engine reports, and the end that writes its entry. */
export interface SpendCall {
  /**
   * What is left of the monthly limit for this call, for a provider that quotes each call (its engine judges the quote against it, since
   * no list price can); absent when no limit is set or the provider's rows carry a price.
   */
  readonly left?: number;
  /**
   * Notes the call's id from the engine's progress: once it is known, the call is accepted and may be charged. A report that the call
   * was refused takes the id back, and the call is never counted. A report of the call's quote holds that amount among the running
   * calls until the call ends.
   */
  readonly noteProgress: (progress: EngineProgress) => void;
  /**
   * Ends the call: `charged` when its frame arrived, `maybe` for any other end. Writes the entry once when the provider accepted the
   * call (a request id is known) and frees what the call held against the limit; a second end does nothing. The entry's amount is the
   * `cost` the provider settled for the call when it answered one, else the estimate.
   */
  readonly settle: (
    how: SpendEntry['state'],
    result?: {
      readonly requestId?: string | undefined;
      readonly frameId?: FrameId | undefined;
      readonly cost?: number | undefined;
    },
  ) => void;
}

/** What starting a paid call needs of the run. */
export interface SpendCallDeps {
  readonly spend?: RunSpend | undefined;
  readonly clock: Clock;
}

/**
 * Judges the frame of a remote job against the monthly limit once more, just before it is sent (the submit could not see what the
 * jobs ahead of it spend), counting the calls running now as spent. Answers the call that records it, or nothing for a job that is
 * not paid. `held` keeps the estimates of the calls running, so two that start together are judged together.
 * @throws {AppError} `CONFLICT` `spend-limit` or `price-unknown`: the job ends failed and nothing is sent.
 */
export const beginSpend = async (
  deps: SpendCallDeps,
  held: Map<JobId, number>,
  record: JobRecord,
  adapter: ModelAdapter,
): Promise<SpendCall | undefined> => {
  const { remote } = adapter.manifest;
  const { spend } = deps;
  if (remote === undefined || spend === undefined) {
    return undefined;
  }
  const { job, resolved } = record;
  const price = await spend.price(remote.provider, remote.endpoint);
  // from here to the reservation nothing awaits, so two jobs that start together never both see the same room
  const estimate = job.estimate ?? estimateOf(price, [resolved], remote.sizes);
  const drawn = drawnFrame(remote.sizes, resolved);
  const billed = price === undefined ? undefined : priceFor(price, drawn);
  const unitPrice = billed === undefined ? undefined : unitPriceAt(billed, drawn);
  const running = [...held.values()].reduce((sum, amount) => sum + amount, 0);
  refuseOverLimit(spend, { model: job.model, remote }, estimate, running);
  const limit = spend.limit();
  const left =
    limit === undefined || !quotesEachCall(remote.provider)
      ? undefined
      : roomUnder(limit, spend, running);
  held.set(job.id, estimate ?? 0);
  let accepted: string | undefined;
  let settled = false;
  return {
    ...(left === undefined ? {} : { left }),
    noteProgress: (progress) => {
      if (progress.quote !== undefined) {
        if (!settled) {
          held.set(job.id, progress.quote); // the quote is what the call will cost: every other call's room counts it from now on
        }
        return;
      }
      accepted = progress.notCharged === true ? undefined : (progress.requestId ?? accepted);
    },
    settle: (how, result) => {
      if (settled) {
        return;
      }
      settled = true;
      held.delete(job.id);
      const requestId = result?.requestId ?? accepted;
      if (requestId === undefined) {
        return; // the provider never accepted the call: nothing was charged
      }
      spend.record({
        at: deps.clock.now().toISOString(),
        provider: remote.provider,
        model: job.model,
        endpoint: remote.endpoint,
        requestId,
        jobId: job.id,
        ...(result?.frameId === undefined ? {} : { frameId: result.frameId }),
        ...(unitPrice === undefined || billed === undefined
          ? {}
          : { units: priceUnits(billed, drawn), unitPrice }),
        currency: SPEND_CURRENCY,
        amount: result?.cost ?? estimate ?? 0,
        state: how,
      });
    },
  };
};
