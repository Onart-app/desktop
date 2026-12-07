/**
 * The studio of an app instance: an instance is attach-only. Its world is started
 * by the broker before the shell, so the shell only waits for `/health` and judges the build; it never
 * runs the launcher (which would start a real studio with the real engine) and shows no «starting» window.
 */
import { judgeBuild } from './server-lifecycle.ts';

import type { ClockPort, HealthPort } from './ports.ts';
import type { Health } from '@onart/contracts';
import type { LifecycleConfig, StudioStart } from './server-lifecycle.ts';

/** How long the shell waits for the world's `/health`. */
export const ATTACH_TIMEOUT_MS = 30_000;

/** How often it asks. */
export const ATTACH_POLL_MS = 500;

/** The ports the attach uses. */
export interface AttachPorts {
  readonly health: HealthPort;
  readonly clock: ClockPort;
}

/** Asks `/health` until it answers or `deadline` (epoch ms) passes; the last answer, undefined for none. */
const waitForHealth = async (ports: AttachPorts, deadline: number): Promise<Health | undefined> => {
  const health = await ports.health.check();
  if (health !== undefined || ports.clock.now() >= deadline) return health;
  await ports.clock.sleep(ATTACH_POLL_MS);
  return waitForHealth(ports, deadline);
};

/**
 * Waits until the studio on `config.port` answers `/health` (at most `timeoutMs`), then judges its
 * build like `ensureStudio` does (the dev layout accepts the world's `dev`). A studio that never
 * answers is a `failed` problem; no launcher is ever called.
 */
export const attachStudio = async (
  ports: AttachPorts,
  config: LifecycleConfig,
  timeoutMs: number = ATTACH_TIMEOUT_MS,
): Promise<StudioStart> => {
  config.endpoint?.set(config.port);
  const health = await waitForHealth(ports, ports.clock.now() + timeoutMs);
  if (health !== undefined) return judgeBuild(config, health, config.port, true);
  return {
    kind: 'problem',
    problem: {
      kind: 'failed',
      message: `No studio answers at http://127.0.0.1:${String(config.port)}/health within ${String(timeoutMs / 1000)} s (an instance never starts one)`,
      logTail: '',
    },
  };
};
