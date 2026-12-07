/**
 * The phases of a start, one log line each with the time since the process was launched, so a slow start on a PC shows where its time
 * went (`phase` lines of `main.log`).
 */
import type { ShellPorts } from './ports.ts';

/** The moments of a start that are logged, in the order a start passes them. */
export type StartPhase =
  'app-ready' | 'window-created' | 'start-page-painted' | 'backend-healthy' | 'studio-shown';

/**
 * Logs `phase` with the milliseconds since `launchedAt` (the process's creation time, epoch ms; without it the line carries no time).
 * Never throws: a log must not cost the start anything.
 */
export const markPhase = (
  ports: Pick<ShellPorts, 'log' | 'clock'>,
  launchedAt: number | undefined,
  phase: StartPhase,
): void => {
  const now = ports.clock?.now() ?? Date.now();
  ports.log.info('phase', {
    phase,
    sinceLaunchMs: launchedAt === undefined ? undefined : Math.round(now - launchedAt),
  });
};
