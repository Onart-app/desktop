import { sideIn } from '../http/remote-guard.ts';

import type { UiRoutes } from '../ui-door.ts';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/**
 * The handlers of the `ui` group: `command` waits for the window's answer (the studio's `no-window` after 3 s), `reply` is the
 * window's answer, `log` appends the front's lines to `logs/web.log`, except those of a window on the session side: nothing of the
 * session reaches a file that outlives it, and agents read this one. The lines are counted as written, as the window
 * cannot tell.
 */
export const uiRouter = (os: Implementer, deps: UiRoutes) => ({
  ui: {
    command: os.ui.command.handler(({ input, signal }) => deps.uiCommand(input, signal)),
    reply: os.ui.reply.handler(({ input }) => deps.uiReply(input)),
    log: os.ui.log.handler(({ input, context }) =>
      sideIn(context) === 'session' ? { written: input.lines.length } : deps.uiLog(input),
    ),
  },
});
