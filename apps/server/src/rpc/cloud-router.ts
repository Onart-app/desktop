import type { ApiContract, CloudCheck, CloudCheckInput, CloudSpend } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The use cases of the `cloud` group: the money side of the models that run on other servers, and the check of a connection. */
export interface CloudRoutes {
  /** `cloud.spend`: this month's paid calls and their sum, read from the spend record. */
  cloudSpend: () => CloudSpend;
  /** `cloud.check`: asks a service (typed, or a stored connection's) for its models; stores nothing. */
  cloudCheck: (input: CloudCheckInput, signal: AbortSignal | undefined) => Promise<CloudCheck>;
}

/** The handlers of the `cloud` group; `createRouter` spreads them into the router. */
export const cloudRouter = (os: Implementer, deps: CloudRoutes) => ({
  cloud: {
    spend: os.cloud.spend.handler(() => deps.cloudSpend()),
    check: os.cloud.check.handler(({ input, signal }) => deps.cloudCheck(input, signal)),
  },
});
