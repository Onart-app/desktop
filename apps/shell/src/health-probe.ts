import { HealthSchema } from '@onart/contracts/light';

import type { HealthPort } from './ports.ts';

/** How long one `/health` request may take; the server answers at once or not at all. */
const PROBE_TIMEOUT_MS = 1500;

/**
 * `GET <origin>/health` (`origin` is read at each call: the port can change) with a short timeout. An Onart server answers 200 with the
 * contract's `Health`; a 503 `starting`, a refused connection, a timeout, another program's page or
 * a body that is not a `Health` all read as «no Onart server here» (the launcher tells them apart).
 */
export const fetchHealthPort = (origin: () => string): HealthPort => ({
  check: async () => {
    try {
      const response = await fetch(`${origin()}/health`, {
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      if (!response.ok) return undefined;
      const parsed = HealthSchema.safeParse(await response.json());
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  },
});
