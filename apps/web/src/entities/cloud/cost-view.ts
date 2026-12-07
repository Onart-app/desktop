import { drawnFrame, frameEstimate, roundMoney } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';

import type { CloudSettings, CreditState, PricedFrame, ProviderPrice } from '@onart/contracts';

/** A sum as the interface writes its digits: whole dollars bare, below a dollar three places, else two («10», «0.025», «0.10», «1.20»). */
export function moneyText(amount: number): string {
  const sum = roundMoney(amount);
  if (Number.isInteger(sum)) {
    return String(sum);
  }
  return sum >= 1 ? sum.toFixed(2) : sum.toFixed(3).replace(/0$/, '');
}

/** What a request's cost is read from: the model's price, the frame on screen, how many frames, and the month's sums. */
export interface CostFacts {
  /** The price the studio read for the model; absent while it is not known. */
  readonly price: ProviderPrice | undefined;
  /** The size of one frame and the references it sends; absent while the panel cannot tell it. */
  readonly frame: PricedFrame | undefined;
  /** The sizes the model's service takes, where it takes a list: the frame is priced at the listed size it is drawn at. */
  readonly sizes?: readonly string[] | undefined;
  /** The frames the press makes in all. */
  readonly count: number;
  /** `settings.get`'s cloud section: the limit, what the month spent and what is left. */
  readonly cloud: Pick<CloudSettings, 'limit' | 'spent' | 'left'> | undefined;
  /** Whether the model's service quotes each call before it is sent: with no list price the limit is judged by that quote, not by the panel. */
  readonly quoted?: boolean;
}

/** What the generate button and its tooltip say of a remote model's request. */
export interface CostView {
  /** One frame's estimate; absent while the price or the size is unknown. */
  readonly each: number | undefined;
  /** The whole request's estimate; absent with `each`. */
  readonly total: number | undefined;
  /** The state of credit and limits this request stands in: the limit reached or its price unknown while a limit is set, else none. */
  readonly state: CreditState | null;
  /** The button's aside, «≈ $0.10»; empty while the cost is unknown. */
  readonly aside: string;
  /** The button's tooltip lines: the frame times the count and the month's spending. */
  readonly lines: readonly string[];
}

/** The state a request stands in against the monthly limit: none without a limit; with one, its price unknown or the room too small. */
function stateOf(
  total: number | undefined,
  cloud: CostFacts['cloud'],
  quoted: boolean,
): CreditState | null {
  const limit = cloud?.limit;
  if (limit === undefined) {
    return null;
  }
  if (total === undefined) {
    return quoted ? null : 'price-unknown';
  }
  return total > (cloud?.left ?? limit) ? 'limit-reached' : null;
}

/**
 * The cost of the request the generate button would send on a remote model: the price times the frame's units times the count,
 * judged against the month's limit. One pure function every surface of the panel reads, so the button, its tooltip and the gate
 * agree. A local model has none (`null`).
 */
export function costViewOf(remote: boolean, facts: CostFacts): CostView | null {
  if (!remote) {
    return null;
  }
  const { price, count, cloud } = facts;
  const frame = facts.frame === undefined ? undefined : drawnFrame(facts.sizes, facts.frame);
  const each = price === undefined || frame === undefined ? undefined : frameEstimate(price, frame);
  const total = each === undefined ? undefined : roundMoney(each * count);
  const words = w().web.entities.cloud;
  const month =
    cloud === undefined
      ? []
      : [
          words.month(
            moneyText(cloud.spent),
            cloud.limit === undefined ? undefined : moneyText(cloud.limit),
          ),
        ];
  return {
    each,
    total,
    state: stateOf(total, cloud, facts.quoted === true),
    aside: total === undefined ? '' : words.approx(moneyText(total)),
    lines:
      each === undefined || total === undefined
        ? month
        : [words.frames(moneyText(each), count, moneyText(total)), ...month],
  };
}

/** What a model's row of the «Модель» menu says of its price: «$0.025 за кадр»; nothing while the price is unknown. */
export function priceMeta(price: ProviderPrice | undefined): string | undefined {
  if (price === undefined) {
    return undefined;
  }
  const words = w().web.entities.cloud;
  return (price.sizes === undefined ? words.perUnit : words.perUnitFrom)(
    moneyText(price.amount),
    price.unit,
  );
}

/** A job's estimate as a queue row writes it, «≈ $0.075» (the job's own times the frames of the row). */
export function estimateWord(estimate: number, frames: number): string {
  return w().web.entities.cloud.approx(moneyText(estimate * frames));
}
