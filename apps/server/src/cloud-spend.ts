/**
 * The money side of the cloud models: the prices the providers charge (read once a key exists, held with their time), what this
 * month has spent (the spend record), and the monthly limit (the user's setting), as the ports core judges a paid call by. Every
 * port reads the live settings at each use, so a limit or a key changed in the settings acts at once.
 */
import { randomUUID } from 'node:crypto';

import { monthOf, roundMoney, SPEND_CURRENCY } from '@onart/contracts';
import { makePriceBook } from '@onart/core';
import { randomIds, systemClock } from '@onart/infra';

import { remoteKeyOf, spendLimitOf } from './settings-cloud.ts';

import type { CloudSpend, SpendKind } from '@onart/contracts';
import type {
  AdapterRegistry,
  AssistantSpend,
  PriceBook,
  PriceReader,
  RunSpend,
  SpendPorts,
  SpendStore,
} from '@onart/core';
import type { SettingsStore } from './settings.ts';

/** This calendar month's sum of the paid calls of one kind (frames of the image models, calls of the assistant) in the PC's time. */
export const spentThisMonth = (store: SpendStore, kind: SpendKind): number => {
  const { from, to } = monthOf(systemClock.now());
  return roundMoney(store.sumBetween(from, to, kind));
};

/** What the money side is built from. */
export interface SpendSideInputs {
  /** The studio's stores: the spend record is `studio.db`'s. */
  readonly stores: { readonly spend: SpendStore };
  readonly adapters: AdapterRegistry;
  /** The live settings: the config in force, and the announcement that the cloud section changed (a price was read, or a call recorded). */
  readonly settings: Pick<SettingsStore, 'config' | 'announce'>;
  /** The engines: the one that reads the prices of the remote models, none when they read none. */
  readonly setup: { readonly prices?: PriceReader | undefined };
  /** Ends when the studio's work stops: a price read under way ends with it, before the database closes. */
  readonly stopping: AbortSignal;
}

/** The money side as the server's parts use it. */
export interface SpendSide {
  readonly book: PriceBook;
  /** What a submit judges by. */
  readonly ports: SpendPorts;
  /** What a run judges by and writes its record through. */
  readonly run: RunSpend;
  /** What the assistant's calls on a priced external server are judged and recorded by. */
  readonly assistant: AssistantSpend;
  /** This month's paid calls of every kind and the sum of the image models' (`cloud.spend`). */
  readonly month: () => CloudSpend;
}

/**
 * Builds the money side: the price book over the engines' reader (a read needs a key and is repeated at most once a day), the monthly
 * sum over the spend record and the limit of the live settings. The book is closed when `stopping` is, which ends any read under way.
 */
export const buildSpendSide = (inputs: SpendSideInputs): SpendSide => {
  const { adapters, stopping } = inputs;
  const store = inputs.stores.spend;
  const { config, announce } = inputs.settings;
  const book = makePriceBook({
    reader: inputs.setup.prices ?? (() => Promise.resolve(undefined)),
    endpointsOf: (provider) =>
      adapters
        .list()
        .flatMap(({ manifest: { remote } }) =>
          remote?.provider === provider ? [remote.endpoint] : [],
        ),
    keyOf: (provider) => remoteKeyOf(config(), provider),
    clock: systemClock,
    onRead: announce,
  });
  if (stopping.aborted) {
    book.close();
  } else {
    stopping.addEventListener('abort', book.close, { once: true });
  }
  const ports: SpendPorts = {
    limit: () => spendLimitOf(config()),
    spent: () => spentThisMonth(store, 'image'),
    price: async (provider, endpoint) => {
      await book.ensure(provider);
      return book.peek(provider, endpoint);
    },
  };
  return {
    book,
    ports,
    run: {
      ...ports,
      record: (entry) => {
        store.append({ id: `spn_${randomUUID()}`, ...entry });
        announce();
      },
    },
    assistant: {
      limit: () => config().llm.monthlyLimit,
      spent: () => spentThisMonth(store, 'assistant'),
      record: (call) => {
        store.append({
          id: `spn_${randomUUID()}`,
          at: systemClock.now().toISOString(),
          provider: call.provider,
          model: call.model,
          endpoint: call.endpoint,
          // an answer with no id of its own still stands once in the record
          requestId: call.requestId === '' ? `llm-${randomUUID()}` : call.requestId,
          jobId: randomIds.next('llmTask'),
          kind: 'assistant',
          currency: SPEND_CURRENCY,
          amount: call.amount,
          state: 'charged',
        });
        announce();
      },
    },
    month: () => {
      const { from, to } = monthOf(systemClock.now());
      const limit = spendLimitOf(config());
      return {
        from,
        to,
        currency: SPEND_CURRENCY,
        spent: spentThisMonth(store, 'image'),
        ...(limit === undefined ? {} : { limit }),
        entries: store.between(from, to),
      };
    },
  };
};
