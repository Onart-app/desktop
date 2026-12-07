/**
 * The stop that comes before a restart or a stop of the backend by the user's own hand: the warning first (work in flight is
 * asked about in the window), then the launcher's `down`. The tray, the crash and hang pages and a failed start all go through
 * it, so they judge the stop one way (`downEnded`).
 */
import { DOWN_TIMEOUT_MS } from './quit.ts';
import { downEnded, leadDownArgs } from './server-lifecycle.ts';

import type { ConfirmStop } from './busy-warning.ts';
import type { LauncherRunnerPort } from './ports.ts';
import type { LifecycleConfig } from './server-lifecycle.ts';

/** How a stop ended: the user backed out, the backend is down, or `down` failed or timed out (the backend may still run). */
export type StopOutcome = 'declined' | 'stopped' | 'failed';

/** What a stop is made from. */
export interface BackendStopDeps {
  readonly launcher: LauncherRunnerPort;
  readonly config: LifecycleConfig;
  readonly confirm: ConfirmStop;
  /** Runs once the user has agreed, right before `down` (the tray pauses the watch here). */
  readonly beforeDown?: () => void;
}

/** Asks, then runs `down` (a launcher that cannot even start rejects). */
export const stopBackend = async (
  { launcher, config, confirm, beforeDown }: BackendStopDeps,
  action: 'stop' | 'restart',
): Promise<StopOutcome> => {
  if (!(await confirm(action))) return 'declined';
  beforeDown?.();
  const run = await launcher.run('down', leadDownArgs(config), DOWN_TIMEOUT_MS);
  return downEnded(run) ? 'stopped' : 'failed';
};
