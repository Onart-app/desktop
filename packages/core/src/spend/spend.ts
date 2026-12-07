import {
  DOOR_REFUSAL,
  drawnFrame,
  frameEstimate,
  quotesEachCall,
  roundMoney,
  SPEND_CURRENCY,
} from '@onart/contracts';

import { conflictRefusal } from '../system/index.ts';

import type {
  ManifestRemote,
  ModelId,
  PricedFrame,
  ProviderPrice,
  SpendEntry,
  SpendKind,
} from '@onart/contracts';

/** What a spending judgement reads: the user's monthly limit, what this month has spent, and the provider's price. */
export interface SpendPorts {
  /** The monthly limit in the spend currency, read at every judgement (a change is live); undefined: no limit. */
  readonly limit: () => number | undefined;
  /** This calendar month's sum of the paid calls (`charged` and `maybe` alike). */
  readonly spent: () => number;
  /**
   * The provider's price for one call of the endpoint, as last read; undefined while it is not known (no key, the read failed, a unit
   * or currency the studio does not count). May read the provider once, never more often than the price book allows.
   */
  readonly price: (provider: string, endpoint: string) => Promise<ProviderPrice | undefined>;
}

/** The spending ports of a run, which also writes the record of each paid call (once, when the provider accepted it). */
export interface RunSpend extends SpendPorts {
  /** Appends one paid call to the spend record; a request id already there is ignored. */
  readonly record: (entry: Omit<SpendEntry, 'id'>) => void;
}

/**
 * The spend record's store: append-only (it has no update and no delete), one entry per provider request id. The server judges a
 * month by the instants `monthOf` gives.
 */
export interface SpendStore {
  /** Appends the entry; an entry for a request id already held is ignored. */
  readonly append: (entry: SpendEntry) => void;
  /** The entries with `from <= at < to`, newest first. */
  readonly between: (from: string, to: string) => SpendEntry[];
  /** The sum of the amounts of the entries with `from <= at < to`: of one `kind` when given (an entry with none is an image's), else of all. */
  readonly sumBetween: (from: string, to: string, kind?: SpendKind) => number;
}

/** The model a judgement is about. */
export interface SpendSubject {
  readonly model: ModelId;
  readonly remote: ManifestRemote;
}

/** One frame a price is judged for: its size and the reference pictures it sends. */
export type FrameSize = PricedFrame;

/** A frame a request drafted: its size, and the frame that answers it when it is cached (a cached frame runs nothing). */
export interface DraftedFrame {
  readonly job: FrameSize;
  readonly cached: unknown;
}

/**
 * What the frames are estimated to cost at `price`; unknown (undefined) while the price is, and when it is not known for the size of
 * any one of them (a price quoted by size holds for the sizes it names alone). A service that takes a list of `sizes` draws each frame
 * at the nearest listed one, and the price is looked up by that size, never by the size asked.
 */
export const estimateOf = (
  price: ProviderPrice | undefined,
  frames: readonly FrameSize[],
  sizes?: readonly string[],
): number | undefined => {
  if (price === undefined) {
    return undefined;
  }
  const known = frames.flatMap((frame) => frameEstimate(price, drawnFrame(sizes, frame)) ?? []);
  return known.length === frames.length
    ? roundMoney(known.reduce((sum, one) => sum + one, 0))
    : undefined;
};

/** What is left of the monthly `limit` after this month's spending and the calls running now (`held`). */
export const roomUnder = (limit: number, spend: Pick<SpendPorts, 'spent'>, held: number): number =>
  Math.max(0, roundMoney(limit - spend.spent() - held));

/**
 * Refuses a paid call that would pass the monthly limit, before anything is stored or sent. With no limit nothing is judged. With a limit
 * and no known cost the call cannot be judged, so it is refused too. `held` is what the calls already running will cost.
 * @throws {AppError} `CONFLICT` with `details.reason` `spend-limit` (`price` the estimate, `left` what remains, `currency`) or `price-unknown`.
 */
export const refuseOverLimit = (
  spend: SpendPorts,
  subject: SpendSubject,
  estimate: number | undefined,
  held = 0,
): void => {
  const limit = spend.limit();
  if (limit === undefined) {
    return;
  }
  const details = { model: subject.model, provider: subject.remote.provider };
  if (estimate === undefined) {
    if (quotesEachCall(subject.remote.provider)) {
      return; // the provider's engine asks for the quote and judges it against what is left of the limit, before anything is sent
    }
    throw conflictRefusal(
      DOOR_REFUSAL.priceUnknown,
      `The price of ${subject.model} is not known, so the monthly limit cannot be judged`,
      details,
    );
  }
  const left = roomUnder(limit, spend, held);
  if (estimate > left) {
    throw conflictRefusal(
      DOOR_REFUSAL.spendLimit,
      `${subject.model} would cost about ${String(estimate)} ${SPEND_CURRENCY}, past what is left of this month's limit (${String(left)})`,
      { ...details, price: estimate, left, currency: SPEND_CURRENCY },
    );
  }
};

/**
 * Judges the frames of a request that will run (a cached seed runs nothing) on a remote model against the limit; answers the price the
 * judgement used, which gives each frame its estimate (`withEstimates`). A local model, a request with nothing to run, or a studio with
 * no spending ports judges nothing.
 * @throws {AppError} see {@link refuseOverLimit}.
 */
export const judgeRequest = async (
  spend: SpendPorts | undefined,
  subject: SpendSubject | undefined,
  drafts: readonly DraftedFrame[],
): Promise<ProviderPrice | undefined> => {
  const running = drafts.filter((draft) => draft.cached === undefined);
  if (spend === undefined || subject === undefined || running.length === 0) {
    return undefined;
  }
  const price = await spend.price(subject.remote.provider, subject.remote.endpoint);
  refuseOverLimit(
    spend,
    subject,
    estimateOf(
      price,
      running.map((draft) => draft.job),
      subject.remote.sizes,
    ),
  );
  return price;
};

/** The drafts with the estimate of each frame that will run, from `price`; unchanged while the price is unknown. */
export const withEstimates = <Draft extends DraftedFrame>(
  price: ProviderPrice | undefined,
  drafts: readonly Draft[],
  sizes?: readonly string[],
): (Draft | (Draft & { readonly estimate: number }))[] =>
  drafts.map((draft) => {
    const estimate =
      price === undefined || draft.cached !== undefined
        ? undefined
        : frameEstimate(price, drawnFrame(sizes, draft.job));
    return estimate === undefined ? draft : { ...draft, estimate };
  });
