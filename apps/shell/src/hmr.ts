/**
 * The opt-in hot reload of the dev shell: with `--hmr` the user's window loads the
 * SPA from the Vite dev server of `apps/web` (port 9242, which proxies `/rpc`, `/files` and `/hub` to the
 * studio) instead of the studio's built `dist/`, so an edit shows without a build. It adds one origin to
 * what the guards trust and changes nothing else. Two locks, like the agent API: the flag is refused unless
 * the shell is the dev shell and not packaged (`hmrFlagProblem`), and `main.ts` sets `ShellConfig.hmr` only
 * behind the dev bundle's constant on such a shell. Never on by default: the dev launcher script adds the flag only when asked (`--hmr`).
 */
import { agentAllowed } from './agent-gate.ts';
import { studioOrigin } from './guards.ts';

import type { ShellKind } from './agent-gate.ts';
import type { ShellArgs } from './args.ts';
import type { Origins } from './guards.ts';

/** The port of the SPA's Vite dev server (`apps/web/vite.config.ts`); outside the Figma range 9223-9232. */
export const HMR_PORT = 9242;

/** The one extra origin the guards accept with `--hmr`. */
export const HMR_ORIGIN = studioOrigin(HMR_PORT);

/** The page the window loads with `--hmr` (the SPA is served under `/app/`). */
export const HMR_PAGE = `${HMR_ORIGIN}/app/`;

/** The message for `--hmr` given to a shell that may not have it (a release or installed build, or an instance), or undefined. */
export const hmrFlagProblem = (args: ShellArgs, kind: ShellKind): string | undefined => {
  if (args.hmr === undefined) return undefined;
  if (!agentAllowed(kind)) {
    return '--hmr works only in the repo’s dev shell, not in an installed or release build';
  }
  return args.instance === undefined
    ? undefined
    : '--hmr is for the user’s window, not an app instance';
};

/**
 * What the guards trust: the studio's origin, plus the Vite server's when `hmr` is on. A function, because
 * the studio's port can change under a running shell.
 */
export const pageOrigins =
  (studio: () => string, hmr: boolean): (() => Origins) =>
  () =>
    hmr ? [studio(), HMR_ORIGIN] : studio();
