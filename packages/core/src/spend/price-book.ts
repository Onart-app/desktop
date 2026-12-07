import type { Clock } from '../system/index.ts';
import type { ProviderPrice } from '@onart/contracts';

/** A connection's id, as a manifest's `remote.provider` names it. */
type ConnectionId = string;

/** How long a price read stands before the next one: a price is read at most once a day. */
export const PRICE_REFRESH_MS = 24 * 60 * 60_000;

/** How long after a failed read the next one may be tried (a failure leaves the price unknown, never a fault). */
export const PRICE_RETRY_MS = 10 * 60_000;

/**
 * Reads the prices of some of a provider's models in one call, keyed by endpoint (an endpoint the provider did not price, or priced in a
 * unit or currency the studio does not count, is left out). Answers nothing without making a request when no key is stored.
 * @throws when the provider cannot be reached or refuses the key: the book leaves the prices unknown.
 */
export type PriceReader = (
  provider: ConnectionId,
  endpoints: readonly string[],
  signal: AbortSignal,
) => Promise<Readonly<Record<string, ProviderPrice>> | undefined>;

/** What a price book needs. */
export interface PriceBookDeps {
  readonly reader: PriceReader;
  /** The provider's id of each of its models the studio lists. */
  readonly endpointsOf: (provider: ConnectionId) => readonly string[];
  /** The key now in force for a provider (undefined: none stored, or the provider is off). Only compared with the one a read used. */
  readonly keyOf: (provider: ConnectionId) => string | undefined;
  readonly clock: Clock;
  /** Told once each read has left its answer (the prices or their absence): a window that showed the old answer asks again. */
  readonly onRead?: (() => void) | undefined;
}

/** The prices the studio holds, per provider and endpoint, with the time of the read that gave them. */
export interface PriceBook {
  /** The price held for the endpoint now; undefined while unknown, and always when the provider's key is gone or changed since the read. */
  readonly peek: (provider: ConnectionId, endpoint: string) => ProviderPrice | undefined;
  /**
   * Reads the provider's prices when it must: the key is new or changed, nothing was read, the last read is a day old, or the last read
   * failed and the retry time passed. Never rejects; with no key it makes no request.
   */
  readonly ensure: (provider: ConnectionId) => Promise<void>;
  /** Ends the reads under way: a stopping studio leaves no request behind. */
  readonly close: () => void;
}

/** What one provider's read left. */
interface Held {
  readonly key: string;
  readonly at: number;
  readonly ok: boolean;
  readonly prices: ReadonlyMap<string, ProviderPrice>;
}

/** A read under way, with the key it uses. */
interface Reading {
  readonly key: string;
  readonly done: Promise<void>;
  readonly abort: AbortController;
}

/** Builds the price book: the price of a remote model's frame, read once a key exists, kept in the server's memory. */
export const makePriceBook = (deps: PriceBookDeps): PriceBook => {
  const held = new Map<ConnectionId, Held>();
  const reading = new Map<ConnectionId, Reading>();
  let closed = false;

  const stale = (one: Held, now: number): boolean =>
    now - one.at >= (one.ok ? PRICE_REFRESH_MS : PRICE_RETRY_MS);

  const read = async (
    provider: ConnectionId,
    key: string,
    abort: AbortController,
  ): Promise<void> => {
    let next: Held;
    try {
      const prices = await deps.reader(provider, deps.endpointsOf(provider), abort.signal);
      next = {
        key,
        at: deps.clock.now().getTime(),
        ok: prices !== undefined,
        prices: new Map(Object.entries(prices ?? {})),
      };
    } catch {
      // the price stays unknown and the next read waits for the retry time: a refused or unreachable provider is no fault of a call
      next = { key, at: deps.clock.now().getTime(), ok: false, prices: new Map() };
    }
    if (!abort.signal.aborted && reading.get(provider)?.abort === abort) {
      held.set(provider, next);
      deps.onRead?.();
    }
  };

  return {
    peek: (provider, endpoint) => {
      const one = held.get(provider);
      return one !== undefined && one.key === deps.keyOf(provider)
        ? one.prices.get(endpoint)
        : undefined;
    },
    ensure: async (provider) => {
      const key = deps.keyOf(provider);
      if (key === undefined || closed) {
        held.delete(provider);
        return;
      }
      const current = reading.get(provider);
      if (current?.key === key) {
        await current.done;
        return;
      }
      const one = held.get(provider);
      if (one?.key === key && !stale(one, deps.clock.now().getTime())) {
        return;
      }
      current?.abort.abort(); // a read made with another key is not the answer to this one
      const abort = new AbortController();
      const done = read(provider, key, abort).finally(() => {
        if (reading.get(provider)?.abort === abort) {
          reading.delete(provider);
        }
      });
      reading.set(provider, { key, done, abort });
      await done;
    },
    close: () => {
      closed = true;
      for (const one of reading.values()) {
        one.abort.abort();
      }
    },
  };
};
