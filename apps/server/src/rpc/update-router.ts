import type { ApiContract, UpdateStatus } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The use cases of the `update` group: the state of the release check, and a check on demand. */
export interface UpdateRoutes {
  /** `update.status`: the state as the last check left it. */
  updateStatus: () => UpdateStatus;
  /** `update.check`: asks the release repository now and answers the state after it. */
  updateCheck: () => Promise<UpdateStatus>;
  /** `update.apply`: begins the act that installs the newer release and answers the status at once. */
  updateApply: () => Promise<UpdateStatus>;
  /** `update.cancel`: ends the act while the studio is not yet stopped. */
  updateCancel: () => UpdateStatus;
}

/** The handlers of the `update` group; `createRouter` spreads them into the router. */
export const updateRouter = (os: Implementer, deps: UpdateRoutes) => ({
  update: {
    status: os.update.status.handler(() => deps.updateStatus()),
    check: os.update.check.handler(() => deps.updateCheck()),
    apply: os.update.apply.handler(() => deps.updateApply()),
    cancel: os.update.cancel.handler(() => deps.updateCancel()),
  },
});
